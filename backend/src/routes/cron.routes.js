const { timingSafeEqual } = require('crypto');
const express = require('express');
const { evaluateExpiringPools } = require('../workers/poolFinalizer.worker');

const router = express.Router();

function isAuthorized(authorization, expectedSecret) {
  const match = /^Bearer\s+(.+)$/i.exec(authorization || '');
  if (!match) return false;

  const provided = Buffer.from(match[1]);
  const expected = Buffer.from(expectedSecret);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function createFinalizePoolsHandler({
  evaluatePools = evaluateExpiringPools,
  getSecret = () => process.env.CRON_SECRET,
} = {}) {
  return async (req, res) => {
    const secret = getSecret();
    if (!secret) {
      return res.status(503).json({ error: 'CRON_SECRET is not configured' });
    }

    if (!isAuthorized(req.get('authorization'), secret)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
      const results = await evaluatePools();
      const failed = results.filter((result) => result.action === 'ERROR').length;
      if (failed > 0) {
        return res.status(500).json({
          error: 'One or more pools could not be finalized',
          failed,
        });
      }

      const finalized = results.filter((result) =>
        ['CONFIRMED', 'EXTENDED', 'CANCELLED'].includes(result.action)
      ).length;
      return res.status(200).json({ status: 'ok', finalized });
    } catch (error) {
      console.error('[poolFinalizer] Scheduled sweep failed:', error);
      return res.status(500).json({ error: 'Pool finalizer sweep failed' });
    }
  };
}

router.post('/finalize-pools', createFinalizePoolsHandler());

module.exports = router;
module.exports.createFinalizePoolsHandler = createFinalizePoolsHandler;
