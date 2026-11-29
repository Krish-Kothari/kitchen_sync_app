const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const {
  listConsolidatedPOs,
  getMilkRunRouteForPO,
  markPODispatched,
} = require('../controllers/wholesaler.controller');

const router = express.Router();

router.use(requireAuth, requireRole('WHOLESALER', 'ADMIN'));

router.get('/pos', listConsolidatedPOs);
router.get('/pos/:poId/route', getMilkRunRouteForPO);
router.patch('/pos/:poId/dispatch', markPODispatched);

module.exports = router;
