const { it, before, after } = require('node:test');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const { member } = require('./helpers/member');
const { getPool } = require('../src/db/pool');
const { userModel } = require('../src/models/user.model');
const { sessionSettings, session } = require('../src/config');
const auth = require('../src/services/auth.service');
const testServer = require('./helpers/server');

const app = testServer();
before(prepareDatabase);
after(closeDatabase);
const password = randomBytes(20).toString('hex');
const details = (label) => ({ name: 'New Member', email: label + '@example.org', password });
const signup = (body) => request(app).post('/api/auth/register').send(body);
const login = (body) => request(app).post('/api/auth/login').send(body);
const me = (token) => member(app, token).get('/api/auth/me');

it('registers one account under concurrent mixed case requests', async () => {
  const input = { ...details('Mixed'), role: 'alumni', name: 'M'.repeat(120), department: 'D'.repeat(150),
    graduationYear: 2100, company: 'Lab', jobTitle: 'Assistant' };
  for (const bad of [{ role: 'admin' }, { role: 'faculty' }, { password: 'too short' },
    { graduationYear: 1949 }, { graduationYear: 2101 }, { isAlumni: false }, { name: 'm'.repeat(121) }]) {
    await signup({ ...input, ...bad }).expect(400);
  }
  const pair = await Promise.all([signup(input), signup({ ...input, email: input.email.toLowerCase() })]);
  assert.deepEqual(pair.map((item) => item.status).sort(), [201, 409]);
  const { user, token } = pair.find((item) => item.status === 201).body;
  assert.equal(user.email, input.email.toLowerCase());
  assert.equal(user.isAlumni, true);
  assert.equal(user.emailVerified, false);
  assert.equal(user.company, input.company);
  assert.equal(user.jobTitle, input.jobTitle);
  assert.doesNotMatch(JSON.stringify(user), /password|hash|session|secret|token/i);
  assert.deepEqual((await me(token).expect(200)).body, user);
  await login({ ...input, password: 'incorrect password' }).expect(401);
  await login(input).expect(200);
  const { rows: [record] } = await getPool().query('SELECT password_hash FROM users WHERE id=$1', [user.id]);
  assert.match(record.password_hash, /^\$argon2id\$/);
  assert.ok(!record.password_hash.includes(password));
});

it('invalidates stale credentials and rejects conflicting sessions', async () => {
  const input = details('lifecycle');
  const { body: { user, token } } = await signup(input).expect(201);
  const { body: second } = await login(input).expect(200);
  await me('broken').expect(401);
  const claims = jwt.decode(token);
  const expired = jwt.sign({ ...claims, exp: claims.iat - 1 }, session.secret);
  await me(expired).expect(401);
  await me(token).set('Cookie', 'alumni_session=' + second.token).expect(401);
  await member(app, token).post('/api/auth/logout').expect(204);
  await me(second.token).expect(401);
  await request(app).get('/api/auth/me').set('Cookie', 'alumni_session=' + token).expect(401);
  const active = (await login(input).expect(200)).body.token;
  await userModel.update(user.id, { role: 'faculty' });
  await me(active).expect(401);
  const fresh = (await login(input).expect(200)).body;
  assert.equal(fresh.user.role, 'faculty');
  assert.equal(fresh.user.isAlumni, false);
  await userModel.delete(user.id);
  await me(fresh.token).expect(401);
});

it('activates a legacy record once and binds links to the current address', async () => {
  const input = details('legacy');
  const user = await userModel.create(input);
  const activate = (token) => request(app).post('/api/auth/activate').send({ token, password });
  await login(input).expect(401);
  await signup(input).expect(409);
  const old = await auth.issueLink(user.id, 'activate');
  await userModel.update(user.id, { email: 'other@example.org' });
  await userModel.update(user.id, { email: input.email });
  await activate(old).expect(400);
  const expired = await auth.issueLink(user.id, 'activate');
  await getPool().query('UPDATE account_links SET expires_at=now() WHERE user_id=$1', [user.id]);
  await activate(expired).expect(400);
  const token = await auth.issueLink(user.id, 'activate');
  await assert.rejects(auth.consumeLink(token, 'verify'), { status: 400 });
  const results = await Promise.all([activate(token), activate(token)]);
  assert.deepEqual(results.map((item) => item.status).sort(), [204, 400]);
  await activate(token).expect(400);
  const { body } = await login(input).expect(200);
  assert.equal(body.user.id, user.id);
  assert.equal(body.user.emailVerified, true);
});

it('binds browser forms to the session and checks local redirects', async () => {
  const input = details('browser');
  const browser = request.agent(app);
  const csrf = (html) => html.match(/name="_csrf" value="([^"]+)"/)[1];
  const page = await browser.get('/register').expect(200);
  await browser.post('/register').type('form').send(input).expect(403);
  const form = { ...input, _csrf: csrf(page.text), next: '//example.org', confirmPassword: password };
  await browser.post('/register').type('form').send({ ...form, confirmPassword: 'other' }).expect(400);
  const result = await browser.post('/register').type('form').send(form).expect(303);
  assert.equal(result.headers.location, '/dashboard');
  assert.match(result.headers['set-cookie'][0], /HttpOnly.*SameSite=Lax/);
  const logout = await browser.get('/logout').expect(200);
  await browser.get('/api/auth/me').expect(200);
  await browser.post('/logout').type('form').send({ _csrf: form._csrf }).expect(403);
  await browser.post('/logout').set('Origin', 'https://example.org').type('form')
    .send({ _csrf: csrf(logout.text) }).expect(403);
  await browser.post('/logout').type('form').send({ _csrf: csrf(logout.text) }).expect(303);
  await browser.get('/api/auth/me').expect(401);
  const other = request.agent(app);
  const signIn = async () => {
    const screen = await other.get('/login').expect(200);
    await other.post('/login').type('form').send({ ...input, _csrf: csrf(screen.text) }).expect(303);
    return other.get('/api/auth/me').expect(200);
  };
  const initial = await signIn();
  await auth.logout(initial.body.id);
  assert.equal((await signIn()).body.id, initial.body.id);
});

it('guards legacy user writes and production configuration', async () => {
  const production = { NODE_ENV: 'production', APP_URL: 'https://example.org' };
  assert.throws(() => sessionSettings(production), /JWT_SECRET/);
  assert.equal(sessionSettings({ ...production, JWT_SECRET: password }).secure, true);
  const { body: { token } } = await signup(details('unprivileged')).expect(201);
  const victim = await userModel.create(details('protected'));
  const path = '/api/users/' + victim.id;
  await request(app).patch(path).send({ role: 'admin' }).expect(401);
  await member(app, token).patch(path).send({ email: 'invalid@example.org' }).expect(403);
  await member(app, token).post('/users/' + victim.id + '/delete').expect(403);
  assert.deepEqual(await userModel.findById(victim.id), victim);
});

it('requires an explicit active verified account for the first administrator', async () => {
  const firstAdmin = require('../src/db/first-admin');
  const candidate = (await signup(details('verified')).expect(201)).body.user;
  await assert.rejects(firstAdmin(candidate.id), /already exists/);
  await getPool().query("UPDATE users SET role='faculty' WHERE role='admin'");
  await assert.rejects(firstAdmin(candidate.id), /verified/);
  const verification = await auth.issueLink(candidate.id, 'verify');
  await auth.consumeLink(verification, 'verify');
  const results = await Promise.allSettled([firstAdmin(candidate.id), firstAdmin(candidate.id)]);
  assert.deepEqual(results.map((item) => item.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await userModel.findById(candidate.id)).role, 'admin');
});

it('uses the assigned Render origin unless a custom public origin is configured', () => {
  const deployment = {
    NODE_ENV: 'production', JWT_SECRET: password, RENDER: 'true',
    RENDER_EXTERNAL_URL: 'https://campus.onrender.com',
  };
  assert.equal(sessionSettings(deployment).origin, deployment.RENDER_EXTERNAL_URL);
  const custom = 'https://campus.example.org';
  assert.equal(sessionSettings({ ...deployment, APP_URL: custom }).origin, custom);
  assert.throws(() => sessionSettings({ ...deployment, RENDER: 'false' }), /HTTPS/);
  for (const url of ['http://campus.onrender.com', 'https://campus.onrender.com.invalid', 'https://campus.onrender.com/login']) {
    assert.throws(() => sessionSettings({ ...deployment, RENDER_EXTERNAL_URL: url }), /origin|HTTPS/);
  }
});
