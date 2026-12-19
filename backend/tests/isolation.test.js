const { it } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');
const { Pool } = require('pg');
const { testDatabase } = require('../src/config/test-database');
const { allow, host, verifyIsolation } = require('./helpers/network');

const env = {
  ALUMNI_TEST_ID: 'ab'.repeat(12), ALUMNI_TEST_KEY: 'cd'.repeat(24), ALUMNI_TEST_PORT: '51234',
};

it('rejects inherited database settings before connecting', () => {
  for (const key of ['PGHOST', 'PGOPTIONS', 'PGDATABASE', 'DB_NAME', 'DB_HOST', 'DATABASE_URL', 'TEST_DB_NAME']) {
    assert.throws(() => testDatabase({ ...env, [key]: 'untrusted' }), /external database/);
  }
});

it('requires fresh coordinates and a strict port', () => {
  for (const field of Object.keys(env)) {
    assert.throws(() => testDatabase({ ...env, [field]: '' }), /isolated/);
  }
  for (const port of ['1023', '5432', '5432abc', ' 1024', '65536', '1e4', '']) {
    assert.throws(() => testDatabase({ ...env, ALUMNI_TEST_PORT: port }), /isolated/);
  }
  for (const port of ['1024', '65535']) {
    assert.equal(testDatabase({ ...env, ALUMNI_TEST_PORT: port }).port, Number(port));
  }
});

it('rejects an unexpected database, role, address, port or run marker before writes', async () => {
  const target = testDatabase(env);
  const good = { db: target.database, role: target.user, host, port: target.port, marker: env.ALUMNI_TEST_ID };
  await assert.rejects(target.onConnect({ query: async () => ({ rows: [] }) }), /unverified/);
  for (const key of Object.keys(good)) {
    let writes = 0;
    const client = {
      async query(sql) {
        if (!sql.trimStart().startsWith('SELECT ')) writes++;
        return { rows: [{ ...good, [key]: 'different' }] };
      },
    };
    await assert.rejects(target.onConnect(client), /unverified/);
    assert.equal(writes, 0);
  }
});

it('checks every new physical connection before the pool releases it', async () => {
  const config = testDatabase(process.env);
  let checks = 0;
  const pool = new Pool({ ...config, max: 2, async onConnect(client) {
    await config.onConnect(client);
    if (++checks === 2) throw new Error('Second connection rejected');
  } });
  const first = await pool.connect();
  try {
    await assert.rejects(pool.query('SELECT 1'), /Second connection rejected/);
    assert.equal(checks, 2);
  } finally {
    first.release();
    await pool.end();
  }
});

it('blocks off-host traffic and only permits registered listeners until close', async () => {
  verifyIsolation();
  const server = net.createServer((socket) => socket.end()).listen(0, host);
  await once(server, 'listening');
  const { port } = server.address();
  try {
    assert.throws(() => net.connect(port, host), /blocked/);
    allow(server);
    assert.throws(() => net.connect(port, '127.0.0.2'), /blocked/);
    const socket = net.connect(port, host);
    await once(socket, 'close');
  } finally {
    server.close();
    await once(server, 'close');
  }
  assert.throws(() => net.connect(port, host), /blocked/);
});
