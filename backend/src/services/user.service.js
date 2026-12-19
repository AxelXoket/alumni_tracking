const { userModel } = require('../models/user.model');
const HttpError = require('../lib/http-error');
const { validate, EMAIL_PATTERN } = require('../lib/validate');

const ROLES = ['alumni', 'student', 'faculty', 'admin'];

const USER_SCHEMA = {
  name: { required: true, min: 2, max: 120 },
  email: {
    required: true,
    max: 255,
    lowercase: true,
    pattern: EMAIL_PATTERN,
    patternMessage: 'email must be a valid email address',
  },
  role: { oneOf: ROLES, default: 'alumni' },
  department: { max: 150 },
  company: { max: 150 },
  jobTitle: { max: 150 },
  bio: { max: 2000 },
  isAlumni: { type: 'boolean' },
  graduationYear: { type: 'integer', minValue: 1950, maxValue: 2100 },
};

async function ensureEmailIsFree(email, ownerId) {
  const existing = await userModel.findByEmail(email);
  if (existing && existing.id !== ownerId) {
    throw HttpError.conflict(`A user with email ${email} already exists`);
  }
}

function parseFilters({ role, search } = {}) {
  const filters = {};
  if (role) {
    filters.role = String(role).toLowerCase();
    if (!ROLES.includes(filters.role)) {
      throw HttpError.badRequest(`role filter must be one of: ${ROLES.join(', ')}`);
    }
  }
  if (search && String(search).trim()) filters.search = String(search).trim();
  return filters;
}

async function listUsers(query, account) {
  return userModel.findAll({ ...parseFilters(query), privateSearch: account?.role === 'admin' });
}

async function getUser(id) {
  const user = await userModel.findById(id);
  if (!user) throw HttpError.notFound(`User ${id} not found`);
  return user;
}

function accountData(body, schema = USER_SCHEMA, options) {
  if (body && Object.hasOwn(body, 'avatarUrl')) throw HttpError.badRequest('Change the image on your profile');
  return validate(body, schema, options);
}

async function updateProfile(id, data, media) {
  const { avatarUrl, ...changes } = data;
  if (avatarUrl) changes.avatarUrl = await media.upload(avatarUrl);
  if (!Object.keys(changes).length) throw HttpError.badRequest('Enter a profile change');
  return userModel.update(id, changes);
}

async function createUser(body) {
  const data = accountData(body, USER_SCHEMA);
  await ensureEmailIsFree(data.email);
  return userModel.create(data);
}

async function replaceUser(id, body) {
  await getUser(id);
  const data = accountData(body, USER_SCHEMA);
  delete data.role;
  await ensureEmailIsFree(data.email, id);
  return userModel.update(id, data);
}

async function updateUser(id, body) {
  await getUser(id);
  const changes = accountData(body, USER_SCHEMA, { partial: true });
  if (changes.email) await ensureEmailIsFree(changes.email, id);
  return userModel.update(id, changes);
}

async function administer(id, account, role) {
  const { transaction } = require('../db/pool');
  await transaction(async (client) => {
    await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query("SELECT id FROM users WHERE role='admin' AND password_hash IS NOT NULL");
    if (!rows.some((row) => row.id === account.id)) throw new HttpError(403, 'Administrator access required');
    const target = id.toLowerCase();
    if (!role && account.id === target) throw HttpError.conflict('You cannot delete your own account');
    if (role !== 'admin' && rows.length === 1 && rows[0].id === target) {
      throw HttpError.conflict('Keep at least one active administrator');
    }
    const result = role
      ? await client.query('UPDATE users SET role=$1 WHERE id=$2', [role, id])
      : await client.query('DELETE FROM users WHERE id=$1', [id]);
    if (!result.rowCount) throw HttpError.notFound('User not found');
  });
}

async function deleteUser(id, account) {
  const user = await getUser(id);
  await administer(user.id, account);
  return user;
}

async function changeRole(id, body, account) {
  const { role } = validate(body, { role: { required: true, oneOf: ROLES } });
  await getUser(id);
  await administer(id, account, role);
  return getUser(id);
}

async function deletionImpact(id) {
  const { rows: [row] } = await require('../db/pool').getPool().query(`
    SELECT count(*)::int AS applications FROM applications a
    JOIN job_postings j ON j.id=a.job_posting_id WHERE j.user_id=$1 OR a.user_id=$1`, [id]);
  return row.applications;
}

async function getRoleCounts() {
  return userModel.countByRole();
}

module.exports = {
  USER_SCHEMA,
  accountData,
  updateProfile,
  ROLES,
  listUsers,
  getUser,
  createUser,
  replaceUser,
  updateUser,
  deleteUser,
  changeRole,
  deletionImpact,
  getRoleCounts,
};
