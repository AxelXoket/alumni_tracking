const request = require('supertest');
const { randomBytes } = require('node:crypto');
const { getPool } = require('../../src/db/pool');
const auth = require('../../src/services/auth.service');

let adminToken;
const password = randomBytes(20).toString('hex');
let fixtureHash;

async function enableAdmin() {
  const db = getPool();
  const { rows: [item] } = await db.query("SELECT id FROM users WHERE role = 'admin'");
  if (!fixtureHash) {
    const token = await auth.issueLink(item.id, 'activate');
    await auth.consumeLink(token, 'activate', password);
    const { rows: [row] } = await db.query('SELECT password_hash FROM users WHERE id=$1', [item.id]);
    fixtureHash = row.password_hash;
  } else {
    await db.query('UPDATE users SET password_hash=$1, email_verified=true WHERE id=$2', [fixtureHash, item.id]);
  }
  adminToken = auth.signSession(item.id, 1);
}

function member(app, token = adminToken) {
  if (!token) throw new Error('Enable a test account before making requests');
  return Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) =>
    [method, (path) => request(app)[method](path).auth(token, { type: 'bearer' })]));
}

async function tokenFor(id) {
  const { rows: [account] } = await getPool().query(
    'UPDATE users SET password_hash=COALESCE(password_hash,$1) WHERE id=$2 RETURNING session_version', [fixtureHash, id]);
  return auth.signSession(id, account.session_version);
}

async function asUser(app, id) {
  return member(app, await tokenFor(id));
}

module.exports = { tokenFor, asUser, enableAdmin, member, getAdminToken: () => adminToken };
