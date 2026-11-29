const { EventEmitter } = require('events');

const POOL_EVENTS = {
  CREATED: 'pool.created',
  UPDATED: 'pool.updated',
  CONFIRMED: 'pool.confirmed',
  EXTENDED: 'pool.extended',
  CANCELLED: 'pool.cancelled',
};

const poolEventBus = new EventEmitter();
poolEventBus.setMaxListeners(30);

module.exports = {
  POOL_EVENTS,
  poolEventBus,
};
