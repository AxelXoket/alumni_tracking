const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const request = require('supertest');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const { member } = require('./helpers/member');
const testServer = require('./helpers/server');
const { createWeather } = require('../src/services/weather.service');
const { createMedia } = require('../src/services/media.service');

const current = { temperature_2m: 17, wind_speed_10m: 8, weather_code: 3, time: 1784116800 };
let now = current.time * 1000;
const calls = [];
let broken = false;
const weather = createWeather({ now: () => now, request: async (url, options) => {
  calls.push({ url, options });
  if (broken) throw new Error('Offline');
  return { ok: true, json: async () => ({ current }) };
} });

const settings = {
  CLOUDINARY_CLOUD_NAME: 'campus', CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: randomBytes(18).toString('hex'), AVATAR_SOURCE_HOSTS: 'images.example.org',
};
const source = 'https://images.example.org/photo.jpg';
const target = 'https://res.cloudinary.com/campus/image/upload/v1/new.jpg';
let destination = target;
const uploads = [];
const media = createMedia(settings, { now: () => now, request: async (url, options) => {
  uploads.push({ url, body: options.body });
  return { ok: true, json: async () => ({ resource_type: 'image', secure_url: destination }) };
} });
const app = testServer({ weather, media });
const offline = testServer();
before(prepareDatabase);
after(closeDatabase);

it('shares the campus observation across panels and retries at the cache boundary', async () => {
  const admin = member(app);
  const read = () => request(app).get('/api/services/campus-weather').expect(200);
  const [dashboard, panel, api] = await Promise.all([admin.get('/dashboard'), admin.get('/admin'), read()]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.hostname, 'api.open-meteo.com');
  for (const page of [dashboard, panel]) {
    assert.match(page.text, /17 °C/);
    assert.match(page.text, /Overcast/);
    assert.ok(page.text.includes(api.body.observation.measuredAt));
  }
  assert.equal(api.body.observation.wind, 8);
  now += 599999;
  await read();
  assert.equal(calls.length, 1);
  now++;
  broken = true;
  const { body } = await read();
  assert.equal(calls.length, 2);
  assert.equal(body.status, 'stale');
  assert.deepEqual(body.observation, api.body.observation);
  await admin.get('/admin').expect(/Showing the last reading/);
  now += 30000;
  broken = false;
  assert.equal((await read()).body.status, 'current');
});

it('joins pending requests and rejects invalid weather without inventing a reading', async () => {
  let count = 0;
  const { promise, resolve } = Promise.withResolvers();
  const service = createWeather({ request: () => { count++; return promise; } });
  const attempts = [service.read(), service.read(), service.read()];
  resolve({ ok: true, json: async () => ({ current: { ...current, wind_speed_10m: -1 } }) });
  for (const item of await Promise.all(attempts)) {
    assert.equal(item.status, 'unavailable');
    assert.equal(item.observation, null);
  }
  assert.equal(count, 1);
  const local = await request(offline).get('/api/services/campus-weather').expect(200);
  assert.equal(local.body.status, 'disabled');
  assert.equal(local.body.observation, null);
});

it('signs a trusted image and displays only the returned campus asset', async () => {
  const admin = member(app);
  const { body: user } = await admin.get('/api/auth/me');
  for (const bad of [source.replace('https', 'http'), source.replace('images.', 'other.'),
    source.replace('org/', 'org.evil.org/'), source + '?token=private', source.replace('jpg', 'svg')]) {
    await admin.post('/profile').send({ avatarUrl: bad }).expect(400);
  }
  assert.equal(uploads.length, 0);
  await admin.patch('/api/users/' + user.id).send({ avatarUrl: source }).expect(400);
  await admin.post('/profile').send({ avatarUrl: source }).expect(303);
  assert.equal(uploads.length, 1);
  const { url, body } = uploads[0];
  assert.equal(url, 'https://api.cloudinary.com/v1_1/campus/image/upload');
  assert.equal(body.get('file'), source);
  assert.deepEqual([...body.keys()].sort(), ['api_key', 'file', 'signature', 'timestamp']);
  assert.equal(body.get('signature'), createHash('sha256').update(
    'timestamp=' + Math.floor(now / 1000) + settings.CLOUDINARY_API_SECRET).digest('hex'));
  for (const path of ['/profile', '/users', '/users/' + user.id]) {
    assert.ok((await admin.get(path).expect(200)).text.includes('src="' + target + '"'));
  }
  await admin.post('/profile').send({ avatarUrl: 'https://other.example.org/bad.jpg' }).expect(400);
  assert.equal((await admin.get('/api/auth/me')).body.avatarUrl, target);
  for (const other of [target.replace('campus', 'stranger'), source, target + '?private', target.replace('jpg', 'svg')]) {
    destination = other;
    await admin.post('/profile').send({ name: 'Changed Name', avatarUrl: source }).expect(502);
    const me = (await admin.get('/api/auth/me')).body;
    assert.equal(me.avatarUrl, target);
    assert.equal(me.name, user.name);
  }
});

it('keeps credentials and addresses out of public status and uses local initials', async () => {
  const result = await request(app).get('/api/services/status').expect(200);
  for (const value of [settings.CLOUDINARY_API_KEY, settings.CLOUDINARY_API_SECRET, source, target]) {
    assert.ok(!result.text.includes(value));
  }
  assert.equal(result.body.media.provider, 'Cloudinary');
  const local = await request(offline).get('/api/services/media-status').expect(200);
  assert.equal(local.body.enabled, false);
  const { text, headers } = await member(offline).get('/profile').expect(200);
  assert.match(text, /<span class="avatar avatar--lg"/);
  assert.ok(!text.includes(target) && !headers['content-security-policy'].includes('cloudinary'));
  await member(offline).post('/profile').send({ avatarUrl: source }).expect(503);
});

it('bounds the weather request and handles a provider timeout', async (t) => {
  const abort = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 2500);
    abort.abort();
    return abort.signal;
  });
  let aborted = false;
  const service = createWeather({ request: async (url, { signal }) => {
    aborted = signal.aborted;
    signal.throwIfAborted();
  } });
  assert.equal((await service.read()).status, 'unavailable');
  assert.equal(aborted, true);
});
