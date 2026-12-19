const { it } = require('node:test');
const assert = require('node:assert/strict');
const { operation, contract, missing, qualifies } = require('./helpers/routes');

it('separates nested operations and drops query strings before recording coverage', () => {
  const uuid = require('node:crypto').randomUUID();
  const path = '/api/users/' + uuid + '/jobs/' + uuid + '/applications';
  assert.equal(operation('GET', path + '?token=private'), 'GET /api/users/:id/jobs/:id/applications');
  assert.notEqual(operation('POST', path), operation('GET', path));
  assert.notEqual(operation('GET', path), operation('GET', path + '/' + uuid));
  assert.ok(!contract.includes(operation('GET', '/api/users/no-such-member')));
});

it('detects a lost method even when another method uses the same path', () => {
  const absent = 'GET /api/jobs';
  assert.ok(contract.includes(absent) && contract.includes('POST /api/jobs'));
  const observed = new Set(contract);
  assert.deepEqual(missing(observed), []);
  observed.delete(absent);
  assert.deepEqual(missing(observed), [absent]);
  assert.equal(missing(new Set()).length, contract.length);
});

it('excludes failed posts, sign-in redirects and unrelated errors from route coverage', () => {
  assert.ok(qualifies('POST /jobs', 303, '/jobs?status=created'));
  assert.ok(qualifies('GET /404', 404));
  assert.ok(qualifies('GET /error-test', 500));
  assert.ok(qualifies('GET /api/health', 200));
  assert.ok(!qualifies('POST /jobs', 303, '/jobs?error=invalid'));
  assert.ok(!qualifies('GET /admin', 302, '/login?next=/admin'));
  assert.ok(!qualifies('GET /admin', 302, '/login'));
  assert.ok(!qualifies('GET /admin', 302, '/login/'));
  assert.ok(qualifies('POST /reset-password', 303, '/login'));
  assert.ok(!qualifies('GET /admin', 403));
  assert.ok(!qualifies('GET /admin', 500));
  assert.ok(!qualifies('GET /admin', 302, '/404'));
});

it('retries a busy database directory only after its own shutdown', async () => {
  const { stopDatabase } = require('./run');
  const folder = 'test-run';
  const busy = { code: 'EBUSY', syscall: 'rmdir', path: folder };
  const calls = [];
  const stop = async (error, remove = (...args) => calls.push(args)) =>
    stopDatabase({ stop: async () => { throw error; } }, folder, remove);
  await stop(busy);
  assert.equal(calls.length, 1);
  const [[path, options]] = calls;
  assert.equal(path, folder);
  assert.ok(options.recursive && options.maxRetries > 0 && options.retryDelay > 0);
  for (const change of [{ code: 'EPERM' }, { syscall: 'unlink' }, { path: folder + '-other' }]) {
    await assert.rejects(stop({ ...busy, ...change }), change);
  }
  await assert.rejects(stop(busy, async () => { throw new Error('Still locked'); }), /Still locked/);
  await stopDatabase({ stop: async () => {} }, folder, () => assert.fail('Unexpected cleanup'));
  assert.equal(calls.length, 1);
});
