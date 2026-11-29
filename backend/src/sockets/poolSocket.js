const { Server } = require('socket.io');
const { verifyToken } = require('../utils/auth');
const { getHubRoomKey, isValidCoordinate } = require('../utils/geo');
const { POOL_EVENTS, poolEventBus } = require('../events/poolEvents');

let ioInstance = null;
let bridgeCleanup = null;

function createSocketAuthMiddleware() {
  return (socket, next) => {
    try {
      const authToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();

      if (!authToken) {
        return next(new Error('Authentication token required for socket connection'));
      }

      const payload = verifyToken(authToken);
      socket.user = {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
      };
      return next();
    } catch (_err) {
      return next(new Error('Invalid or expired socket authentication token'));
    }
  };
}

/**
 * Bridges domain events from poolEventBus to Socket.io geographic hub rooms.
 * Keeps Express controllers and background cron workers decoupled from Socket.io.
 */
function attachPoolEventBridge(io, bus = poolEventBus) {
  const onCreated = ({ hubRoomKey, pool }) => {
    if (!pool) return;
    const room = hubRoomKey || getHubRoomKey(pool.centerLatitude, pool.centerLongitude);
    io.to(room).emit('pool:created', {
      hubRoomKey: room,
      pool,
      emittedAt: new Date().toISOString(),
    });
  };

  const onUpdated = ({ hubRoomKey, pool, tierTransition, joinedByKitchenId }) => {
    if (!pool) return;
    const room = hubRoomKey || getHubRoomKey(pool.centerLatitude, pool.centerLongitude);
    const payload = {
      hubRoomKey: room,
      pool,
      tierTransition: tierTransition || null,
      joinedByKitchenId: joinedByKitchenId || null,
      emittedAt: new Date().toISOString(),
    };

    io.to(room).emit('pool:updated', payload);
    io.to(`pool_${pool.id}`).emit('pool:updated', payload);

    if (tierTransition?.tierUpgraded) {
      io.to(room).emit('pool:tier_unlocked', {
        poolId: pool.id,
        commodityName: pool.commodity?.name,
        hubLocality: pool.hubLocality,
        ...tierTransition,
        emittedAt: payload.emittedAt,
      });
    }
  };

  const onLifecycleChange = (eventName) => ({ hubRoomKey, pool, meta }) => {
    if (!pool) return;
    const room = hubRoomKey || getHubRoomKey(pool.centerLatitude, pool.centerLongitude);
    const payload = {
      hubRoomKey: room,
      pool,
      meta: meta || null,
      emittedAt: new Date().toISOString(),
    };
    io.to(room).emit(eventName, payload);
    io.to(`pool_${pool.id}`).emit(eventName, payload);
  };

  const onConfirmed = onLifecycleChange('pool:confirmed');
  const onExtended = onLifecycleChange('pool:extended');
  const onCancelled = onLifecycleChange('pool:cancelled');

  bus.on(POOL_EVENTS.CREATED, onCreated);
  bus.on(POOL_EVENTS.UPDATED, onUpdated);
  bus.on(POOL_EVENTS.CONFIRMED, onConfirmed);
  bus.on(POOL_EVENTS.EXTENDED, onExtended);
  bus.on(POOL_EVENTS.CANCELLED, onCancelled);

  return () => {
    bus.off(POOL_EVENTS.CREATED, onCreated);
    bus.off(POOL_EVENTS.UPDATED, onUpdated);
    bus.off(POOL_EVENTS.CONFIRMED, onConfirmed);
    bus.off(POOL_EVENTS.EXTENDED, onExtended);
    bus.off(POOL_EVENTS.CANCELLED, onCancelled);
  };
}

function initPoolSocket(httpServer) {
  if (bridgeCleanup) {
    bridgeCleanup();
    bridgeCleanup = null;
  }

  ioInstance = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  ioInstance.use(createSocketAuthMiddleware());

  ioInstance.on('connection', (socket) => {
    socket.join(`kitchen_${socket.user.id}`);

    socket.on('hub:join', ({ hubRoomKey, latitude, longitude } = {}, ack) => {
      let room =
        typeof hubRoomKey === 'string' && hubRoomKey.startsWith('hub_')
          ? hubRoomKey.trim()
          : null;

      if (!room && isValidCoordinate(Number(latitude), Number(longitude))) {
        room = getHubRoomKey(Number(latitude), Number(longitude));
      }

      if (!room) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'Valid hubRoomKey or coordinates required' });
        }
        return;
      }

      for (const existingRoom of socket.rooms) {
        if (existingRoom.startsWith('hub_') && existingRoom !== room) {
          socket.leave(existingRoom);
        }
      }

      socket.join(room);
      if (typeof ack === 'function') {
        ack({ ok: true, room });
      }
    });

    socket.on('pool:subscribe', ({ poolId } = {}, ack) => {
      if (typeof poolId !== 'string' || !poolId.trim()) {
        if (typeof ack === 'function') ack({ ok: false, error: 'poolId required' });
        return;
      }
      const room = `pool_${poolId.trim()}`;
      socket.join(room);
      if (typeof ack === 'function') ack({ ok: true, room });
    });

    socket.on('pool:unsubscribe', ({ poolId } = {}) => {
      if (typeof poolId === 'string' && poolId.trim()) {
        socket.leave(`pool_${poolId.trim()}`);
      }
    });
  });

  bridgeCleanup = attachPoolEventBridge(ioInstance, poolEventBus);
  return ioInstance;
}

function getIo() {
  return ioInstance;
}

module.exports = {
  initPoolSocket,
  getIo,
  createSocketAuthMiddleware,
  attachPoolEventBridge,
};
