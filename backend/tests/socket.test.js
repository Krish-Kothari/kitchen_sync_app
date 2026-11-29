const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { signToken } = require('../src/utils/auth');
const { POOL_EVENTS } = require('../src/events/poolEvents');
const {
  createSocketAuthMiddleware,
  attachPoolEventBridge,
} = require('../src/sockets/poolSocket');

describe('Socket.io JWT Handshake & EventEmitter Decoupler Tests', () => {
  it('accepts valid JWT in socket handshake and attaches req-style user context', () => {
    const middleware = createSocketAuthMiddleware();
    const token = signToken({
      id: 'kitchen-kothrud-1',
      email: 'spiceroute@cloudpool.dev',
      role: 'KITCHEN_OWNER',
    });

    const mockSocket = { handshake: { auth: { token }, headers: {} } };
    let nextErr = 'NOT_CALLED';

    middleware(mockSocket, (err) => {
      nextErr = err || null;
    });

    assert.equal(nextErr, null);
    assert.equal(mockSocket.user.id, 'kitchen-kothrud-1');
    assert.equal(mockSocket.user.role, 'KITCHEN_OWNER');
  });

  it('rejects missing or invalid JWT during socket handshake', () => {
    const middleware = createSocketAuthMiddleware();
    const missingSocket = { handshake: { auth: {}, headers: {} } };
    let capturedErr = null;

    middleware(missingSocket, (err) => {
      capturedErr = err;
    });

    assert.ok(capturedErr instanceof Error);
    assert.match(capturedErr.message, /required/i);
  });

  it('forwards domain pool:updated and tier_unlocked events to both hub and pool rooms', () => {
    const emitted = [];
    const mockIo = {
      to(room) {
        return {
          emit(event, payload) {
            emitted.push({ room, event, payload });
          },
        };
      },
    };

    const isolatedBus = new EventEmitter();
    const cleanup = attachPoolEventBridge(mockIo, isolatedBus);

    isolatedBus.emit(POOL_EVENTS.UPDATED, {
      hubRoomKey: 'hub_616_2460',
      pool: {
        id: 'pool-99',
        hubLocality: 'Kothrud',
        centerLatitude: 18.5074,
        centerLongitude: 73.8077,
        currentWeight: 100,
        commodity: { name: 'Nashik Red Onions', unit: 'kg' },
      },
      tierTransition: {
        tierUpgraded: true,
        newTierName: 'Tier 2 (Bulk)',
        newUnitPrice: 29,
        priceDropPerUnit: 5,
      },
      joinedByKitchenId: 'kitchen-2',
    });

    cleanup();

    assert.equal(emitted.length, 3);
    assert.deepEqual(
      emitted.map((e) => `${e.room}:${e.event}`),
      [
        'hub_616_2460:pool:updated',
        'pool_pool-99:pool:updated',
        'hub_616_2460:pool:tier_unlocked',
      ]
    );
    assert.equal(emitted[2].payload.newUnitPrice, 29);
  });
});
