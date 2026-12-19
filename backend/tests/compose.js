const { host, ports } = require('./helpers/network');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { once } = require('node:events');
const { createServer } = require('node:net');

const root = join(__dirname, '../..');
const project = 'alumni-check-' + randomBytes(10).toString('hex');
const socket = process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock';
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/^(COMPOSE_|DB_|PG|MAIL|CLOUDINARY_|AVATAR_|TRUST_PROXY|APP_|DOCKER_)/i.test(name)) delete env[name];
}
Object.assign(env, {
  COMPOSE_DISABLE_ENV_FILE: '1', NODE_ENV: 'development', CAMPUS_WEATHER: 'false', MAIL_MODE: 'capture',
  JWT_SECRET: randomBytes(32).toString('hex'), DB_PASSWORD: randomBytes(32).toString('hex'),
  DB_NAME: 'alumni_check', DB_USER: 'check_member', SEED_ON_START: 'false',
});

function compose(...args) {
  console.log(project, ...args);
  return execFileSync('docker', ['--host', socket, 'compose', '-p', project, '-f', 'docker-compose.yml', ...args],
    { cwd: root, env, encoding: 'utf8', timeout: 240000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

async function prepare() {
  const listeners = [];
  try {
    for (const key of ['APP_PORT', 'DB_EXTERNAL_PORT']) {
      const listener = createServer().listen(0, host);
      listeners.push(listener);
      await once(listener, 'listening');
      env[key] = String(listener.address().port);
    }
    env.APP_URL = 'http://' + host + ':' + env.APP_PORT;
    compose('config', '--quiet');
  } finally {
    for (const listener of listeners) listener.close();
  }
}

async function check(path, expected, body, token) {
  const response = await fetch(env.APP_URL + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
  });
  console.log(path, response.status);
  assert.equal(response.status, expected);
  return response.json();
}

async function rehearse() {
  await prepare();
  if (process.argv.includes('--config-only')) return;
  assert.equal(compose('ps', '-aq'), '');
  const wait = ['--wait', '--wait-timeout', '120'];
  try {
    compose('up', '--build', '-d', ...wait);
    assert.equal(compose('port', 'api', '3000'), host + ':' + env.APP_PORT);
    assert.equal(compose('port', 'db', '5432'), host + ':' + env.DB_EXTERNAL_PORT);
    assert.notEqual(compose('exec', '-T', 'api', 'id', '-u'), '0');
    ports.add(Number(env.APP_PORT));
    assert.equal((await check('/api/health', 200)).database.connected, true);
    assert.deepEqual(await check('/api/jobs', 200), []);
    const { token } = await check('/api/auth/register', 201, {
      name: 'Test Member', email: 'compose@example.org', role: 'student', password: randomBytes(24).toString('hex'),
    });
    assert.ok(token);
    const job = await check('/api/jobs', 201, { title: 'Test opening', company: 'Campus' }, token);
    compose('stop', 'db');
    await check('/api/live', 200);
    assert.equal((await check('/api/health', 503)).database.connected, false);
    compose('up', '-d', '--no-build', '--force-recreate', ...wait);
    assert.equal((await check('/api/health', 200)).database.connected, true);
    assert.equal((await check('/api/jobs/' + job.id, 200)).title, job.title);
    console.log('Compose startup, outage and volume recovery verified');
  } finally {
    ports.delete(Number(env.APP_PORT));
    compose('stop');
  }
}

rehearse().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
