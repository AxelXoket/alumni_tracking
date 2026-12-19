const { randomBytes, createHash } = require('node:crypto');
const { hash, verify, Algorithm } = require('@node-rs/argon2');
const jwt = require('jsonwebtoken');
const { userModel } = require('../models/user.model');
const { USER_SCHEMA, accountData } = require('./user.service');
const { session } = require('../config');
const { validate, UUID_PATTERN } = require('../lib/validate');
const HttpError = require('../lib/http-error');
const { getPool, transaction } = require('../db/pool');

const audience = 'alumni-web';
const issuer = 'alumni-tracking';
const invalidLogin = () => new HttpError(401, 'Incorrect email or password');
const invalidLink = () => HttpError.badRequest('Request a new link. This one is invalid or expired.');
const digest = (token) => createHash('sha256').update(token).digest('hex');

async function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 || !password.trim()) {
    throw HttpError.badRequest('Use a password with 12 to 128 characters');
  }
  return hash(password, { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

function signSession(id, version) {
  return jwt.sign({ version }, session.secret, {
    subject: id, algorithm: 'HS256', audience, issuer, expiresIn: session.duration,
    jwtid: randomBytes(16).toString('hex'),
  });
}

async function current(token) {
  let claims;
  try {
    claims = jwt.verify(token, session.secret, { algorithms: ['HS256'], audience, issuer });
  } catch {
    return null;
  }
  if (!UUID_PATTERN.test(claims.sub) || !Number.isInteger(claims.version) || !claims.exp) return null;
  return userModel.findSession(claims.sub, claims.version);
}

async function register(body) {
  const data = accountData(body, { ...USER_SCHEMA, role: { oneOf: ['student', 'alumni'], default: 'student' } });
  if (data.isAlumni !== null && !body.role) data.role = data.isAlumni ? 'alumni' : 'student';
  if (data.isAlumni !== null && data.isAlumni !== (data.role === 'alumni')) {
    throw HttpError.badRequest('Check the graduation status');
  }
  data.isAlumni = data.role === 'alumni';
  data.passwordHash = await passwordHash(body.password);
  try {
    const user = await userModel.create(data);
    return { user, token: signSession(user.id, 0) };
  } catch (error) {
    if (error.code === '23505') throw HttpError.conflict('Email already registered');
    throw error;
  }
}

async function login(body) {
  const { email } = validate(body, { email: USER_SCHEMA.email });
  if (typeof body.password !== 'string' || body.password.length > 128) throw invalidLogin();
  const { rows: [account] } = await getPool().query(
    'SELECT id, password_hash, session_version FROM users WHERE lower(email) = $1', [email]);
  if (!account?.password_hash || !await verify(account.password_hash, body.password)) throw invalidLogin();
  const user = await userModel.findSession(account.id, account.session_version);
  if (!user) throw invalidLogin();
  return { user, token: signSession(user.id, account.session_version) };
}

async function logout(id) {
  await getPool().query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [id]);
}

async function issueLink(id, purpose, address) {
  return transaction(async (client) => {
    const { rows: [account] } = await client.query(
      'SELECT email, password_hash IS NOT NULL AS active FROM users WHERE id = $1 FOR UPDATE', [id]);
    if (!account || (address && account.email !== address) || (purpose === 'activate') === account.active) throw invalidLink();
    const token = randomBytes(32).toString('hex');
    await client.query(`UPDATE account_links SET consumed_at = now()
      WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`, [id, purpose]);
    await client.query(`INSERT INTO account_links (digest, user_id, email, purpose, expires_at)
      VALUES ($1, $2, $3, $4, now() + interval '1 hour')`, [digest(token), id, account.email, purpose]);
    return token;
  });
}

async function recover(body, mail) {
  const { email } = validate(body, { email: USER_SCHEMA.email });
  const { rows: [user] } = await getPool().query(
    'SELECT id, email, password_hash IS NULL AS pending FROM users WHERE lower(email) = $1', [email]);
  if (user) await mail.accountLink(user, user.pending ? 'activate' : 'reset');
}

async function consumeLink(token, purpose, password, at = null) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw invalidLink();
  const key = digest(token);
  const { rows: [link] } = await getPool().query(
    'SELECT user_id FROM account_links WHERE digest = $1 AND purpose = $2 AND consumed_at IS NULL', [key, purpose]);
  if (!link) throw invalidLink();
  const secret = purpose === 'verify' ? null : await passwordHash(password);
  return transaction(async (client) => {
    const { rows: [account] } = await client.query('SELECT email FROM users WHERE id = $1 FOR UPDATE', [link.user_id]);
    if (!account) throw invalidLink();
    const result = await client.query(`UPDATE account_links SET consumed_at = clock_timestamp()
      WHERE digest = $1 AND purpose = $2 AND email = $3 AND consumed_at IS NULL AND expires_at > COALESCE($4::timestamptz, clock_timestamp())`,
    [key, purpose, account.email, at]);
    if (!result.rowCount) throw invalidLink();
    await client.query(`UPDATE users SET email_verified = true, password_hash = COALESCE($2, password_hash)
      WHERE id = $1`, [link.user_id, secret]);
  });
}

module.exports = { signSession, current, register, login, logout, recover, issueLink, consumeLink };
