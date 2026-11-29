const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const {
  verifyHandoff,
  listPendingDeliveries,
} = require('../controllers/delivery.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/pending', listPendingDeliveries);
router.post('/verify', verifyHandoff);

module.exports = router;
