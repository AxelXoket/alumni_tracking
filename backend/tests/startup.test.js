const { it, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const tls = require('node:tls');
const { once } = require('node:events');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { readFile, writeFile } = require('node:fs/promises');
const request = require('supertest');
const { Pool } = require('pg');
const { host, allow } = require('./helpers/network');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const config = require('../src/config');
const { start, stop } = require('../src');
const settings = { host, port: 0, seedOnStart: false };
after(db.close);

async function launch(options = {}) {
  const server = await start({ settings, ...options });
  allow(server);
  require('./helpers/routes').record(server);
  return server;
}

it('requires a verified database certificate for managed connections', async () => {
  const password = randomBytes(20).toString('hex') + '@';
  const url = 'postgresql://app:' + encodeURIComponent(password) + '@db.example.org:5460/records?sslmode=require';
  assert.throws(() => config.sessionSettings({ APP_URL: 'https://user@host.invalid/base' }), /APP_URL/);
  const remote = config.databaseSettings({ DATABASE_URL: url });
  assert.equal(remote.port, 5460);
  assert.equal(remote.password, password);
  assert.equal(remote.database, 'records');
  assert.equal(remote.ssl.rejectUnauthorized, true);
  for (const suffix of ['disable', 'no-verify', 'require&sslcert=abc', 'require&sslmode=disable']) {
    assert.throws(() => config.databaseSettings({ DATABASE_URL: url.replace('require', suffix) }), /DATABASE_URL/);
  }
  assert.throws(() => config.databaseSettings({ DATABASE_URL: url, DB_SSL: 'false' }), /DB_SSL/);
  assert.throws(() => config.databaseSettings({}), /DB_PASSWORD/);
  assert.equal(config.databaseSettings({ DB_PASSWORD: password, DB_HOST: 'db' }).ssl, false);
  const render = config.databaseSettings({ DB_HOST: remote.host, DB_SSL: 'true', DB_PASSWORD: password });
  assert.deepEqual(render.ssl, remote.ssl);
  assert.equal(render.host, remote.host);
  const executable = process.platform === 'win32' ?
    join(process.env.ProgramFiles, 'Git', 'usr', 'bin', 'openssl.exe') : 'openssl';
  const pem = execFileSync(executable, ['req', '-x509', '-nodes', '-newkey', 'ec',
    '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-subj', '/CN=localhost', '-days', '1',
    '-keyout', '-', '-out', '-'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const cert = pem.slice(pem.indexOf('-----BEGIN CERTIFICATE'));
  const probe = tls.createServer({ key: pem, cert }, (socket) => socket.end());
  probe.listen(0, host);
  await once(probe, 'listening');
  allow(probe);
  const connect = async (ssl) => {
    const socket = tls.connect({ host, servername: 'localhost', port: probe.address().port, ...ssl });
    try { await once(socket, 'secureConnect'); } finally { socket.destroy(); }
  };
  try {
    await assert.rejects(connect(remote.ssl), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
    const trusted = config.databaseSettings({ DATABASE_URL: url, DB_CA: cert });
    await connect(trusted.ssl);
  } finally {
    probe.close();
  }
});

it('keeps liveness independent of interrupted database connections and recovers', async () => {
  const server = await launch();
  const broken = net.createServer((socket) => socket.destroy()).listen(0, host);
  await once(broken, 'listening');
  allow(broken);
  try {
    await request(server).get('/health').expect(200);
    await db.close();
    const pool = db.getPool();
    pool.options.port = broken.address().port;
    for (const prefix of ['', '/api']) {
      const live = await request(server).get(prefix + '/live').set('Authorization', 'invalid').expect(200);
      assert.equal(live.body.status, 'alive');
      assert.ok(live.body.uptime.seconds >= 0 && Number.isFinite(Date.parse(live.body.timestamp)));
      const health = await request(server).get(prefix + '/health').expect(503);
      assert.equal(health.body.status, 'degraded');
      assert.equal(health.body.database.connected, false);
    }
    pool.options.port = config.db.port;
    await request(server).get('/api/health').expect(200);
    assert.equal(db.getPool(), pool);
  } finally {
    broken.close();
    await stop(server);
  }
  assert.equal(server.listening, false);
});

it('refuses to listen after cancellation or migration failure and surfaces a port conflict', async (t) => {
  const server = await launch();
  try {
    const controller = new AbortController();
    const opening = start({ settings, signal: controller.signal });
    controller.abort();
    await assert.rejects(opening, { name: 'AbortError' });
    await assert.rejects(start({ settings: { ...settings, port: server.address().port } }), { code: 'EADDRINUSE' });
    const connect = t.mock.method(db.getPool(), 'connect', async () => { throw Error('Migration offline'); });
    await assert.rejects(start({ settings }), /Migration offline/);
    connect.mock.restore();
  } finally {
    await stop(server);
  }
});

it('requires explicit demo seeding and preserves deletions across restarts', async () => {
  assert.equal(config.shouldSeed({}), false);
  assert.equal(config.shouldSeed({ NODE_ENV: 'production', SEED_ON_START: 'true' }), false);
  const demo = config.shouldSeed({ NODE_ENV: 'development', SEED_ON_START: 'true' });
  assert.equal(demo, true);
  await require('./helpers/database').prepareDatabase();
  const { rows: [item] } = await db.getPool().query('SELECT id FROM announcements LIMIT 1');
  await db.getPool().query('DELETE FROM announcements WHERE id=$1', [item.id]);
  await db.close();
  const production = { NODE_ENV: 'production', SEED_ON_START: 'true' };
  const productionSettings = { ...settings, seedOnStart: config.shouldSeed(production) };
  const server = await launch({ settings: productionSettings });
  try {
    assert.equal((await db.getPool().query('SELECT id FROM announcements WHERE id=$1', [item.id])).rowCount, 0);
    await request(server).get('/').expect(200);
  } finally {
    await stop(server);
  }
  const schema = 'empty_' + randomBytes(6).toString('hex');
  await db.getPool().query('CREATE SCHEMA ' + schema);
  await db.close();
  for (let boot = 0; boot < 2; boot++) {
    db.getPool().options.options = '-c search_path=' + schema;
    const fresh = await launch({ settings: productionSettings });
    try {
      await request(fresh).get('/api/announcements').expect(200, []);
      assert.equal((await db.getPool().query('SELECT id FROM users')).rowCount, 0);
    } finally {
      await stop(fresh);
    }
  }
});

it('restores an isolated logical snapshot into a newly migrated schema', async () => {
  const tables = ['users', 'announcements', 'job_postings', 'applications', 'account_links'];
  const file = join(process.env.ALUMNI_TEST_DIR, 'snapshot.json');
  async function snapshot(pool) {
    const entries = {};
    for (const table of tables) {
      const key = table === 'account_links' ? 'digest' : 'id';
      const { rows: [row] } = await pool.query(
        'SELECT coalesce(json_agg(t ORDER BY ' + key + '),\'[]\')::text AS data FROM ' + table + ' t');
      entries[table] = row.data;
    }
    return entries;
  }
  await require('./helpers/database').prepareDatabase();
  const { rows: [admin] } = await db.getPool().query("SELECT id FROM users WHERE role='admin' AND password_hash IS NOT NULL");
  await require('../src/services/auth.service').issueLink(admin.id, 'reset');
  const saved = await snapshot(db.getPool());
  for (const table of tables) assert.ok(JSON.parse(saved[table]).length > 0, table);
  await writeFile(file, JSON.stringify(saved), { mode: 0o600, flag: 'wx' });
  const schema = 'restored_' + randomBytes(6).toString('hex');
  await db.getPool().query('CREATE SCHEMA ' + schema);
  const restored = new Pool({ ...config.db, options: '-c search_path=' + schema });
  try {
    await migrate({ pool: restored, log() {} });
    assert.notDeepEqual(await snapshot(restored), saved);
    const copy = JSON.parse(await readFile(file, 'utf8'));
    for (const table of tables) {
      await restored.query('INSERT INTO ' + table + ' SELECT * FROM json_populate_recordset(NULL::' + table + ', $1)',
        [copy[table]]);
    }
    assert.deepEqual(await snapshot(restored), saved);
  } finally {
    await restored.end();
  }
});

it('imports linked demo records once without changing existing accounts or restoring deletions', async () => {
  await db.close();
  const schema = 'demo_' + randomBytes(6).toString('hex');
  await db.getPool().query('CREATE SCHEMA ' + schema);
  await db.close();
  const pool = db.getPool();
  pool.options.options = '-c search_path=' + schema;
  await migrate();
  const member = await pool.query(
    "INSERT INTO users (name, email, role) VALUES ('Existing', 'existing@example.invalid', 'student') RETURNING *");
  const boot = (value) => launch({ settings: { ...settings,
    importDemo: config.shouldImportDemo({ NODE_ENV: 'production', IMPORT_DEMO: value }) } });
  const servers = [];
  const count = async (table) => (await pool.query('SELECT count(*)::int AS n FROM ' + table)).rows[0].n;
  try {
    assert.equal(config.shouldImportDemo({}), false);
    assert.equal(config.shouldImportDemo({ IMPORT_DEMO: 'true', SEED_ON_START: 'true' }), false);
    servers.push(await boot('false'));
    assert.equal(await count('users'), 1);
    const starts = await Promise.allSettled([boot('true'), boot('true')]);
    for (const result of starts) {
      if (result.status === 'fulfilled') servers.push(result.value);
    }
    for (const result of starts) {
      if (result.status === 'rejected') throw result.reason;
    }
    assert.equal(await count('users'), 7);
    assert.equal(await count('job_postings'), 4);
    assert.equal(await count('announcements'), 3);
    assert.equal(await count('applications'), 4);
    const original = member.rows[0];
    assert.deepEqual((await pool.query('SELECT * FROM users WHERE id=$1', [original.id])).rows[0], original);
    const samples = await pool.query('SELECT * FROM users WHERE id<>$1', [original.id]);
    for (const row of samples.rows) {
      assert.equal(row.password_hash, null);
      assert.equal(row.email_verified, false);
      assert.notEqual(row.role, 'admin');
      assert.match(row.email, /@example\.invalid$/);
      assert.match(row.name, /\(Demo\)$/);
    }
    const jobs = await request(servers[1]).get('/api/jobs').expect(200);
    assert.equal(jobs.body.length, 4);
    assert.ok(jobs.body.every((job) => job.title.startsWith('[Demo] ') && samples.rows.some((row) => row.id === job.userId)));
    const notices = await pool.query('SELECT title, publisher_id FROM announcements');
    assert.ok(notices.rows.every((row) => row.title.startsWith('[Demo] ') &&
      samples.rows.some((person) => person.id === row.publisher_id && person.role === 'faculty')));
    const pairs = await pool.query('SELECT a.user_id, j.user_id AS poster FROM applications a JOIN job_postings j ON j.id=a.job_posting_id');
    assert.equal(pairs.rowCount, 4);
    assert.ok(pairs.rows.every((row) => row.user_id !== original.id && row.user_id !== row.poster));
    await pool.query('DELETE FROM announcements WHERE id=(SELECT id FROM announcements LIMIT 1)');
    servers.push(await boot('true'));
    assert.equal(await count('announcements'), 2);
    assert.equal(await count('users'), 7);
  } finally {
    for (const server of servers) await stop(server);
    await db.close();
  }
});

it('rolls back all demo rows if recording the import fails', async () => {
  const schema = 'rollback_' + randomBytes(6).toString('hex');
  await db.getPool().query('CREATE SCHEMA ' + schema);
  const pool = new Pool({ ...config.db, options: '-c search_path=' + schema });
  try {
    await migrate({ pool });
    await pool.query('ALTER TABLE schema_migrations ADD CONSTRAINT pause_import CHECK (false) NOT VALID');
    await assert.rejects(migrate({ pool, importDemo: true }), { code: '23514', constraint: 'pause_import' });
    for (const table of ['users', 'job_postings', 'applications', 'announcements']) {
      assert.equal((await pool.query('SELECT 1 FROM ' + table + ' LIMIT 1')).rowCount, 0, table);
    }
  } finally {
    await pool.end();
  }
});
