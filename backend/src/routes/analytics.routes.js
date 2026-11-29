const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const { getMyKitchenAnalytics } = require('../controllers/analytics.controller');

const router = express.Router();

router.use(requireAuth);
router.get('/me', getMyKitchenAnalytics);

module.exports = router;
