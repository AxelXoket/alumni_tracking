const { describe, it, before, after } = require('node:test');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const assert = require('node:assert/strict');
const request = require('supertest');
const testServer = require('./helpers/server');

const app = testServer();

before(prepareDatabase);
after(closeDatabase);

describe('health check', () => {
  for (const path of ['/health', '/api/health']) {
    it(`GET ${path} reports the service as healthy`, async () => {
      const res = await request(app).get(path).expect(200);
      assert.equal(res.body.status, 'ok');
      assert.equal(res.body.database.connected, true);
      assert.equal(typeof res.body.uptime.seconds, 'number');
      assert.ok(!Number.isNaN(Date.parse(res.body.timestamp)));
    });
  }
});

describe('GET /hello/:name', () => {
  it('greets the given name', async () => {
    const res = await request(app).get('/hello/Zeynep').expect(200);
    assert.equal(res.body.name, 'Zeynep');
    assert.match(res.body.message, /Hello, Zeynep!/);
  });

  it('decodes URL encoded names', async () => {
    const res = await request(app).get('/hello/Ali%20Veli').expect(200);
    assert.equal(res.body.name, 'Ali Veli');
  });

  it('rejects names longer than 50 characters', async () => {
    const res = await request(app).get(`/hello/${'a'.repeat(51)}`).expect(400);
    assert.equal(typeof res.body.error, 'string');
  });
});

describe('GET /sum/:number1/:number2', () => {
  const cases = [
    ['15', '27', 42],
    ['-5', '3', -2],
    ['2.5', '0.5', 3],
    ['0.1', '0.2', 0.3],
  ];
  for (const [a, b, expected] of cases) {
    it(`${a} + ${b} = ${expected}`, async () => {
      const res = await request(app).get(`/sum/${a}/${b}`).expect(200);
      assert.equal(res.body.result, expected);
      assert.equal(res.body.operation, 'sum');
    });
  }

  it('returns 400 when an operand is not a number', async () => {
    const res = await request(app).get('/sum/abc/4').set('Accept', 'text/html').expect(400);
    assert.equal(typeof res.body.error, 'string');
    assert.match(res.body.message, /number1/);
  });

  it('returns 400 for values such as 1e5 or Infinity', async () => {
    await request(app).get('/sum/1e5/1').expect(400);
    await request(app).get('/sum/Infinity/1').expect(400);
  });
});

describe('pages', () => {
  it('renders the same home page at both entry points', async () => {
    const res = await request(app).get('/').expect(200);
    assert.equal(res.text, (await request(app).get('/home').expect(200)).text);
    await request(app).get('/index.html').expect(302).expect('Location', '/');
    await request(app).get('/about.html').expect(302).expect('Location', '/about');
  });

  for (const path of ['/home', '/about']) {
    it(`GET ${path} renders an HTML page`, async () => {
      const res = await request(app).get(path).expect(200);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.match(res.text, /<nav/);
    });
  }

  it('serves the stylesheet', async () => {
    const res = await request(app).get('/css/main.css').expect(200);
    assert.match(res.headers['content-type'], /text\/css/);
  });
});

describe('API documentation', () => {
  it('serves the OpenAPI document', async () => {
    const res = await request(app).get('/api/openapi.json').expect(200);
    assert.equal(res.body.openapi, '3.0.3');
    assert.ok(res.body.paths['/api/users']);
    assert.ok(res.body.paths['/api/users/{id}']);
    assert.ok(res.body.paths['/api/announcements']);
    assert.ok(res.body.paths['/api/announcements/{id}']);
    assert.ok(res.body.paths['/api/jobs/{id}/applications'].post.responses[409]);
    assert.ok(res.body.paths['/api/users/{id}/jobs'].post);
  });

  it('serves Swagger UI', async () => {
    const res = await request(app).get('/api/docs/').expect(200);
    assert.match(res.text, /swagger-ui/i);
  });
});

describe('unknown routes', () => {
  it('returns a JSON 404 under /api', async () => {
    const res = await request(app).get('/api/does-not-exist').expect(404);
    assert.equal(res.body.error, 'Not Found');
    assert.match(res.body.message, /does not exist/);
  });

  it('returns an HTML 404 page for browsers', async () => {
    const redirect = await request(app).get('/does-not-exist').set('Accept', 'text/html').expect(302);
    assert.match(redirect.headers.location, /^\/404\?/);
    const res = await request(app).get(redirect.headers.location).set('Accept', 'text/html').expect(404);
    assert.match(res.text, /Page not found/);
  });
});
