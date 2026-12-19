const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const request = require('supertest');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const { member } = require('./helpers/member');
const { contract } = require('./helpers/routes');
const testServer = require('./helpers/server');
const { createMailer } = require('../src/services/mail.service');

const mail = createMailer();
const app = testServer({ mail });
before(prepareDatabase);
after(closeDatabase);

it('publishes the methods and path parameters of each API operation', async () => {
  const { body: doc } = await request(app).get('/api/openapi.json').expect(200);
  const published = new Set();
  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const [method, item] of Object.entries(methods)) {
      if (!item.responses) continue;
      const variables = [...path.matchAll(/\{(\w+)\}/g)].map((part) => part[1]);
      const parameters = [...(methods.parameters || []), ...(item.parameters || [])]
        .filter((parameter) => parameter.in === 'path');
      assert.deepEqual(parameters.map((parameter) => parameter.name), variables, path);
      for (const parameter of parameters) assert.equal(parameter.required, true, path);
      const key = method.toUpperCase() + ' ' + path.replace(/\{\w+\}/g, ':id');
      assert.ok(!published.has(key), key);
      published.add(key);
    }
  }
  const api = contract.filter((key) => key.includes(' /api/'));
  assert.ok(api.length > 50);
  assert.deepEqual(api.filter((name) => !published.has(name)), []);
  assert.ok(published.has('POST /api/auth/activate'));
});

it('loads original edit values and reports the local error page', async () => {
  const admin = member(app);
  const user = (await admin.get('/api/auth/me')).body;
  const notice = (await admin.post('/api/announcements').send({ title: 'Read this', author: 'Faculty' }).expect(201)).body;
  for (const [area, item, value] of [['announcements', notice, notice.title], ['users', user, user.email]]) {
    const { text } = await admin.get('/' + area + '/' + item.id + '/edit').expect(200);
    assert.ok(text.includes('value="' + value + '"'));
    assert.match(text, /name="_csrf"/);
  }
  await request(app).get('/error-test').accept('html').expect(500).expect(/Internal server error/i);
});

it('resets a password from the web forms and rejects mismatched entries', async () => {
  const browser = request.agent(app);
  const email = 'forms@example.org';
  const password = randomBytes(16).toString('hex');
  await request(app).post('/api/auth/register').send({ name: 'Form test', email, password }).expect(201);
  const csrf = (html) => html.match(/name="_csrf" value="([^"]+)"/)[1];
  const form = await browser.get('/forgot-password').expect(200);
  await browser.post('/forgot-password').type('form').send({ email, _csrf: csrf(form.text) })
    .expect(200).expect(/check your inbox/);
  const url = new URL(mail.inbox[0].text.split('\n')[1]);
  const page = await browser.get(url.pathname + url.search).expect(200);
  const fields = { token: url.searchParams.get('token'), _csrf: csrf(page.text), password: password + 'updated' };
  await browser.post('/reset-password').type('form').send({ ...fields, confirmPassword: password }).expect(400);
  await browser.post('/reset-password').type('form').send({ ...fields, confirmPassword: fields.password })
    .expect(303).expect('Location', '/login');
  await request(app).post('/api/auth/login').send({ email, password: fields.password }).expect(200);
});
