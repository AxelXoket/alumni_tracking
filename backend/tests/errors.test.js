const { it } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const testServer = require('./helpers/server');
const { saveError } = require('../src/middleware/requests');
const { mkdtemp, readFile, unlink, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');

const lines = [];
const incidents = [];
const warnings = [];
const app = testServer({ logs: {
  access: { write: (line) => lines.push(JSON.parse(line)) },
  report: (entry) => incidents.push(entry),
} });
const unavailable = testServer({ production: true, logs: {
  report: () => { throw new Error('Disk unavailable'); }, warn: (text) => warnings.push(text),
} });

it('records preflight, assets, greeting and redirect once without private values', async () => {
  const start = lines.length;
  await request(app).options('/api/users').expect(204);
  await request(app).get('/css/main.css').expect(200);
  await request(app).get('/hello/private-name?token=private-key').expect(200);
  await request(app).get('/api/docs').expect(301);
  const rows = lines.slice(start);
  assert.deepEqual(rows.map((r) => r.status), [204, 200, 200, 301]);
  assert.equal(new Set(rows.map((r) => r.requestId)).size, 4);
  assert.ok(rows.every((r) => r.durationMs >= 0 && Date.parse(r.time) && r.type));
  assert.equal(rows[2].route, '/hello/:name');
  assert.doesNotMatch(JSON.stringify(rows), /private-/);
});

it('correlates invalid JSON with one safe incident', async () => {
  const start = incidents.length;
  const res = await request(app).post('/api/users?token=private-key').type('json')
    .set('Cookie', 'session=private-cookie').send('{"name":"private-data"').expect(400);
  const record = incidents.at(-1);
  assert.equal(incidents.length, start + 1);
  assert.equal(record.issue, 'INVALID_JSON');
  assert.equal(record.requestId, res.headers['x-request-id']);
  assert.equal(res.body.requestId, record.requestId);
  assert.equal(res.body.path, '/api/users');
  assert.equal(res.body.method, 'POST');
  assert.ok(Date.parse(res.body.timestamp));
  assert.doesNotMatch(JSON.stringify([record, res.body]), /private-/);
});

it('gives specific guidance for missing IDs, singular paths and wrong methods', async () => {
  const missing = await request(app).delete('/api/users').expect(404);
  assert.match(missing.body.reason, /target ID/);
  const typo = await request(app).get('/api/user').expect(404);
  assert.match(typo.body.reason, /\/api\/users/);
  const method = await request(app).post('/health').expect(404);
  assert.match(method.body.reason, /GET/);
});

it('returns JSON to XHR and format requests even with HTML preferred', async () => {
  await request(app).get('/missing').accept('html').set('X-Requested-With', 'XMLHttpRequest')
    .expect(404).expect('Content-Type', /json/);
  await request(app).get('/missing?format=json').accept('html').expect(404).expect('Content-Type', /json/);
});

it('strips private query values and escapes the missing path on the final page', async () => {
  const res = await request(app).get('/absent?token=private-key').accept('html').expect(302);
  assert.doesNotMatch(res.headers.location, /private-key/);
  const final = await request(app).get(res.headers.location).expect(404);
  assert.match(final.text, /\/absent/);
  assert.match(final.text, /Check the paths/);
  const html = await request(app).get('/404.html').query({ path: '<script>alert(1)</script>' }).expect(404);
  assert.match(html.text, /&lt;script&gt;/);
  assert.doesNotMatch(html.text, /<script>alert/);
});

it('limits local diagnostics to server errors and hides exception details', async () => {
  for (const [value, expected] of [[499, 500], [500, 500], [503, 503], [599, 599], [600, 500]]) {
    const count = incidents.length;
    const res = await request(app).get('/api/error-test?status=' + value).expect(expected);
    assert.equal(incidents.length, count + 1);
    assert.equal(incidents.at(-1).status, expected);
    assert.doesNotMatch(JSON.stringify(incidents.at(-1)), /Local diagnostic|stack/);
    assert.equal(res.body.status, expected);
    assert.equal(res.body.reason, 'Internal server error');
    assert.doesNotMatch(res.text, /Local diagnostic|stack/);
  }
  const page = await request(app).get('/error-test?status=503').accept('html').expect(503);
  assert.ok(page.text.includes(page.headers['x-request-id']));
});

it('hides invalid path input in framework errors', async () => {
  const res = await request(app).get('/hello/private-%FF').expect(400);
  assert.doesNotMatch(res.text, /private-/);
});

it('keeps the error response when reporting fails and diagnostics are disabled', async () => {
  await request(unavailable).get('/api/error-test').expect(404);
  assert.deepEqual(warnings, ['Error log unavailable']);
});

it('appends separate JSON records without replacing earlier incidents', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'alumni-errors-'));
  const file = path.join(directory, 'error.logs');
  try {
    await saveError({ status: 400 }, directory);
    await saveError({ status: 503 }, directory);
    const records = (await readFile(file, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.deepEqual(records, [{ status: 400 }, { status: 503 }]);
  } finally {
    await unlink(file).catch(() => {});
    await rmdir(directory);
  }
});
