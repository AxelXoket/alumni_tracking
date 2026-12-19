const { Pool } = require('pg');
const config = require('../config');

let pool = null;

// The pool is created lazily so that importing this module never opens a
// connection (tests and the in-memory parts of the app do not need one).
function getPool() {
  if (!pool) {
    pool = new Pool({ ...config.db, max: 10, connectionTimeoutMillis: 3000, idleTimeoutMillis: 30000 });
    pool.on('error', () => console.error('PostgreSQL connection lost'));
  }
  return pool;
}

async function ping() {
  try {
    await getPool().query({ text: 'SELECT 1', query_timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

async function close() {
  if (pool) {
    const current = pool;
    pool = null;
    await current.end();
  }
}

async function transaction(action) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { getPool, ping, close, transaction };
