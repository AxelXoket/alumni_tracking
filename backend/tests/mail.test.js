const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const request = require('supertest');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const { member } = require('./helpers/member');
const testServer = require('./helpers/server');
const { createMailer } = require('../src/services/mail.service');
const { userModel } = require('../src/models/user.model');
const { consumeLink } = require('../src/services/auth.service');
const { getPool, transaction } = require('../src/db/pool');
const { session } = require('../src/config');

const mail = createMailer();
const app = testServer({ mail });
const config = { MAIL_FROM: 'inbox@example.org', MAIL_MODE: 'api', MAILTRAP_TOKEN: randomBytes(8).toString('hex') };
const outage = testServer({ mail: createMailer(config, { request: async () => { throw Error('Offline'); } }) });
const password = randomBytes(16).toString('hex');
const details = (label) => ({ email: label + '@example.org', name: 'New Member', password });
const signup = (label, server = app) => request(server).post('/api/auth/register').set('Host', 'other.invalid')
  .send(details(label)).expect(201);
const recover = (email, server = app) => request(server).post('/api/auth/forgot-password').send({ email }).expect(202);
const reset = (token) => request(app).post('/api/auth/reset-password').send({ token, password: password + 'new' });
function link(path) {
  const { text, html } = mail.inbox[0];
  const url = new URL(text.split('\n')[1]);
  assert.equal(url.origin, session.origin);
  assert.equal(url.pathname, path);
  assert.equal(html.match(/href="([^"]+)"/)[1], url.href);
  return url.searchParams.get('token');
}

before(prepareDatabase);
after(closeDatabase);

it('verifies once and rejects a stale recipient under the account lock', async () => {
  const { body } = await signup('verify');
  assert.equal(body.verification, 'captured');
  const token = link('/verify-email');
  assert.ok(!JSON.stringify(body).includes(token));
  const path = '/api/auth/verify-email?token=' + token;
  await reset(token).expect(400);
  await request(app).head(path).expect(204);
  await request(app).get(path).expect(204);
  await request(app).get(path).expect(400);
  assert.equal((await userModel.findById(body.user.id)).emailVerified, true);
  await userModel.update(body.user.id, { email: 'changed@example.org' });
  assert.equal(await mail.accountLink(body.user, 'reset'), 'failed');
  await signup('web');
  await request(app).get('/verify-email?token=' + link('/verify-email')).expect(200).expect(/Email verified/);
});

it('returns the same recovery result for absent, pending and active accounts during outages', async () => {
  const absent = (await recover('missing@example.org')).body;
  const pending = await userModel.create(details('pending'));
  assert.deepEqual((await recover(pending.email)).body, absent);
  const token = link('/activate');
  await request(app).post('/api/auth/activate').send({ token, password }).expect(204);
  assert.deepEqual((await recover(pending.email)).body, absent);
  link('/reset-password');
  const { body } = await signup('offline', outage);
  assert.equal(body.verification, 'failed');
  assert.deepEqual((await recover(body.user.email, outage)).body, absent);
  await request(outage).post('/api/auth/login').send(details('offline')).expect(200);
});

it('expires reset links and allows a single concurrent change with session revocation', async () => {
  const { body } = await signup('reset');
  const { id, email } = body.user;
  const login = () => request(app).post('/api/auth/login').send(details('reset'));

  const at = new Date('2026-01-01T00:00:00Z');
  for (const offset of [-1, 0, 1]) {
    await recover(email);
    await getPool().query('UPDATE account_links SET expires_at=$2 WHERE user_id=$1', [id, new Date(+at + offset)]);
    const attempt = consumeLink(link('/reset-password'), 'reset', password, at);
    if (offset > 0) await attempt;
    else await assert.rejects(attempt, { status: 400 });
  }
  const firstSession = (await login()).body.token;
  const secondSession = (await login()).body.token;
  for (const seconds of [-1, 0]) {
    await recover(email);
    await getPool().query("UPDATE account_links SET expires_at=now()+$2*interval '1 second' WHERE user_id=$1", [id, seconds]);
    await reset(link('/reset-password')).expect(400);
  }
  await recover(email);
  const old = link('/reset-password');
  await recover(email);
  await reset(old).expect(400);
  const token = link('/reset-password');
  let pending;
  await transaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    pending = Promise.all([reset(token), reset(token)]);
    const limit = Date.now() + 5000;
    while (Date.now() < limit) {
      const { rows } = await client.query(`SELECT pid FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%'`);
      if (rows.length === 2) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
      await client.query('SELECT pg_stat_clear_snapshot()');
    }
    assert.fail('Both resets must wait for the locked account');
  });
  const attempts = await pending;
  assert.deepEqual(attempts.map((item) => item.status).sort(), [204, 400]);
  await login().expect(401);
  for (const value of [body.token, firstSession, secondSession]) await member(app, value).get('/api/auth/me').expect(401);
  await request(app).post('/api/auth/login').send({ email, password: password + 'new' }).expect(200);
});

const sample = { to: 'test@example.org', subject: 'Test subject', message: 'Private message' };
it('limits test sending to administrators and redacts the latest five events', async () => {
  const { body } = await signup('regular');
  const token = link('/verify-email');
  await member(app, body.token).post('/api/admin/mail-test').send(sample).expect(403);
  const admin = member(app);
  await admin.post('/admin/mail-test').type('form').send(sample).expect(303);
  for (let i = 0; i < 6; i++) {
    await admin.post('/api/admin/mail-test').send(sample).expect(200, { status: 'captured' });
  }
  for (const to of ['bad', 'one@example.org,two@example.org']) {
    await admin.post('/api/admin/mail-test').send({ ...sample, to }).expect(400);
  }
  const fresh = await signup('history');
  const verification = link('/verify-email');
  await recover(fresh.body.user.email);
  const recovery = link('/reset-password');
  const result = await admin.get('/api/admin/overview').expect(200);
  assert.equal(result.body.mail.history.length, 5);
  const panel = (await admin.get('/admin').expect(200)).text;
  for (const value of [token, verification, recovery, sample.to, sample.message, sample.subject]) {
    assert.ok(!result.text.includes(value) && !panel.includes(value));
  }
});

it('distinguishes provider acceptance from refusal and disabled delivery', async () => {
  const disabled = createMailer({ NODE_ENV: 'production' });
  assert.equal(await disabled.test(sample), 'unavailable');
  assert.equal(disabled.inbox.length, 0);
  let call;
  const api = createMailer(config, { request: async (url, options) => {
    call = { url, options };
    return { ok: true, json: async () => ({ success: true }) };
  } });
  assert.equal(await api.test(sample), 'accepted');
  assert.equal(call.url, 'https://send.api.mailtrap.io/api/send');
  assert.equal(call.options.headers.Authorization, 'Bearer ' + config.MAILTRAP_TOKEN);
  assert.equal(JSON.parse(call.options.body).to[0].email, sample.to);
  const reject = createMailer(config, { request: async () => ({ ok: true, json: async () => ({ success: false }) }) });
  assert.equal(await reject.test(sample), 'failed');
  let options;
  const smtp = createMailer({ ...config, MAIL_MODE: 'smtp', MAILTRAP_USER: 'test', MAILTRAP_PASSWORD: password },
    { transport: (input) => {
      options = input;
      return { sendMail: async ({ to }) => ({ accepted: [to] }) };
    } });
  assert.equal(await smtp.test(sample), 'accepted');
  assert.equal(options.requireTLS, true);
  assert.equal(options.host, 'live.smtp.mailtrap.io');
});
