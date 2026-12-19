// Image downloads use the system proxy. Test requests stay on the registered loopback port.
const buildEnv = { ...process.env };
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
const settings = {
  COMPOSE_DISABLE_ENV_FILE: '1', NODE_ENV: 'development', CAMPUS_WEATHER: 'false', MAIL_MODE: 'capture',
  JWT_SECRET: randomBytes(32).toString('hex'), DB_PASSWORD: randomBytes(32).toString('hex'),
  DB_NAME: 'alumni_check', DB_USER: 'check_member', SEED_ON_START: 'false',
};
for (const target of [buildEnv, env]) {
  for (const name of Object.keys(target)) {
    if (/^(COMPOSE_|DB_|PG|MAIL|CLOUDINARY_|AVATAR_|TRUST_PROXY|APP_|DOCKER_|BUILDX_|BUILDKIT_)/i.test(name)) delete target[name];
  }
}

let step;
function compose(...args) {
  step = args[0];
  const base = ['pull', 'build'].includes(step) ? buildEnv : env;
  console.log(project, ...args);
  return execFileSync('docker', ['--host', socket, 'compose', '-p', project, '-f', 'docker-compose.yml', ...args],
    { cwd: root, env: { ...base, ...settings }, encoding: 'utf8', timeout: 240000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }).trim();
}

async function prepare() {
  const listeners = [];
  try {
    for (const key of ['APP_PORT', 'DB_EXTERNAL_PORT']) {
      const listener = createServer().listen(0, host);
      listeners.push(listener);
      await once(listener, 'listening');
      settings[key] = String(listener.address().port);
    }
    settings.APP_URL = 'http://' + host + ':' + settings.APP_PORT;
    compose('config', '--quiet');
  } finally {
    for (const listener of listeners) listener.close();
  }
}

async function check(path, expected, body, token) {
  step = path;
  const response = await fetch(settings.APP_URL + path, {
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
  compose('pull', 'db');
  compose('build', '--builder', 'default', 'api');
  const wait = ['--wait', '--wait-timeout', '120'];
  try {
    compose('up', '--no-build', '-d', ...wait);
    assert.equal(compose('port', 'api', '3000'), host + ':' + settings.APP_PORT);
    assert.equal(compose('port', 'db', '5432'), host + ':' + settings.DB_EXTERNAL_PORT);
    assert.notEqual(compose('exec', '-T', 'api', 'id', '-u'), '0');
    ports.add(Number(settings.APP_PORT));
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
    ports.delete(Number(settings.APP_PORT));
    const lastStep = step;
    compose('stop');
    step = lastStep;
  }
}

rehearse().catch((error) => {
  const detail = error.stderr?.trim().split('\n').at(-1) || error.message.split('\n')[0];
  const message = detail.replaceAll(settings.DB_PASSWORD, '[redacted]').replaceAll(settings.JWT_SECRET, '[redacted]')
    .replaceAll('%', '%25').slice(0, 300);
  console.error((process.env.GITHUB_ACTIONS ? '::error::' : '') + 'Compose ' + step + ' failed. ' + message);
  process.exitCode = 1;
});
