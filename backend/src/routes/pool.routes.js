const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const { idempotencyGuard } = require('../middleware/idempotency');
const {
  getNearbyPools,
  getMySubOrders,
  getPoolById,
  createSeedPool,
  joinPool,
} = require('../controllers/pool.controller');
const { getMyPoolInvoice } = require('../controllers/invoice.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/nearby', getNearbyPools);
router.get('/my-orders', getMySubOrders);
router.post('/seed', idempotencyGuard({ required: false }), createSeedPool);
router.post('/:poolId/join', idempotencyGuard({ required: true }), joinPool);
router.get('/:poolId/invoice', getMyPoolInvoice);
router.get('/:poolId', getPoolById);

module.exports = router;
