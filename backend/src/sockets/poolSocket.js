const { Server } = require('socket.io');
const { verifyToken } = require('../utils/auth');
const { getHubRoomKey, isValidCoordinate } = require('../utils/geo');

let ioInstance = null;

function initPoolSocket(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  // Authenticate every WebSocket handshake with the kitchen's JWT
  ioInstance.use((socket, next) => {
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
  });

  ioInstance.on('connection', (socket) => {
    socket.join(`kitchen_${socket.user.id}`);

    socket.on('hub:join', ({ hubRoomKey, latitude, longitude } = {}, ack) => {
      let room = typeof hubRoomKey === 'string' && hubRoomKey.startsWith('hub_')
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

      // Leave previous hub rooms before joining the new cluster room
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

  return ioInstance;
}

function getIo() {
  return ioInstance;
}

function emitPoolCreated({ hubRoomKey, pool }) {
  if (!ioInstance || !pool) return;
  const room = hubRoomKey || getHubRoomKey(pool.centerLatitude, pool.centerLongitude);
  ioInstance.to(room).emit('pool:created', {
    hubRoomKey: room,
    pool,
    emittedAt: new Date().toISOString(),
  });
}

function emitPoolUpdated({ hubRoomKey, pool, tierTransition, joinedByKitchenId }) {
  if (!ioInstance || !pool) return;
  const room = hubRoomKey || getHubRoomKey(pool.centerLatitude, pool.centerLongitude);
  const payload = {
    hubRoomKey: room,
    pool,
    tierTransition: tierTransition || null,
    joinedByKitchenId: joinedByKitchenId || null,
    emittedAt: new Date().toISOString(),
  };

  ioInstance.to(room).emit('pool:updated', payload);
  ioInstance.to(`pool_${pool.id}`).emit('pool:updated', payload);

  if (tierTransition?.tierUpgraded) {
    ioInstance.to(room).emit('pool:tier_unlocked', {
      poolId: pool.id,
      commodityName: pool.commodity?.name,
      hubLocality: pool.hubLocality,
      ...tierTransition,
      emittedAt: payload.emittedAt,
    });
  }
}

module.exports = {
  initPoolSocket,
  getIo,
  emitPoolCreated,
  emitPoolUpdated,
};
