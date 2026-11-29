const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createFinalizePoolsHandler } = require('../src/routes/cron.routes');

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

describe('Pool finalizer cron endpoint', () => {
  it('rejects unauthorized requests without running the sweep', async () => {
    let evaluated = false;
    const handler = createFinalizePoolsHandler({
      getSecret: () => 'expected-secret',
      evaluatePools: async () => {
        evaluated = true;
        return [];
      },
    });
    const req = { get: () => 'Bearer wrong-secret' };
    const res = createResponse();

    await handler(req, res);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, 'Unauthorized');
    assert.equal(evaluated, false);
  });

  it('reports the number of pools finalized by an authorized request', async () => {
    const handler = createFinalizePoolsHandler({
      getSecret: () => 'expected-secret',
      evaluatePools: async () => [
        { action: 'CONFIRMED' },
        { action: 'EXTENDED' },
        { action: 'SKIPPED_LOCKED' },
      ],
    });
    const req = { get: () => 'Bearer expected-secret' };
    const res = createResponse();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { status: 'ok', finalized: 2 });
  });

  it('fails explicitly when a pool finalization fails', async () => {
    const handler = createFinalizePoolsHandler({
      getSecret: () => 'expected-secret',
      evaluatePools: async () => [{ action: 'ERROR' }],
    });
    const req = { get: () => 'Bearer expected-secret' };
    const res = createResponse();

    await handler(req, res);

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, {
      error: 'One or more pools could not be finalized',
      failed: 1,
    });
  });
});
