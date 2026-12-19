const config = require('../../src/config');
if (!config.isTest || !config.db.onConnect || !require.cache[require.resolve('./network')]) {
  throw new Error('Run npm test to start an isolated database');
}
const db = require('../../src/db/pool');
const { migrate } = require('../../src/db/migrate');
const { seed } = require('../../src/db/seed');

const quiet = () => {};

async function prepareDatabase() {
  await migrate({ log: quiet });
  await resetDatabase();
}

/**
 * Empties every table and reloads the seed data. CASCADE also empties the
 * tables that reference users (job_postings, applications).
 */
async function resetDatabase() {
  await db.getPool().query('TRUNCATE users, announcements CASCADE');
  await seed({ log: quiet });
  await require('./member').enableAdmin();
}

function closeDatabase() {
  return db.close();
}

module.exports = { prepareDatabase, resetDatabase, closeDatabase };
