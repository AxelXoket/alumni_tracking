const { applicationModel, STATUSES } = require('../models/application.model');
const { jobPostingModel } = require('../models/job-posting.model');
const { userModel } = require('../models/user.model');
const HttpError = require('../lib/http-error');
const { validate, assertUuid, aliases } = require('../lib/validate');

const APPLY_SCHEMA = {
  status: { oneOf: ['applied'], default: 'applied' },
  coverLetter: { max: 2000 },
  resumeUrl: { type: 'https', max: 500 },
};

const EDIT_SCHEMA = { ...APPLY_SCHEMA, status: { required: true, oneOf: STATUSES } };

function applicationData(input) {
  const body = aliases(input, { coverNote: 'coverLetter', cover_letter: 'coverLetter', resume_url: 'resumeUrl',
    user_id: 'userId', jobId: 'jobPostingId', job_posting_id: 'jobPostingId' });
  if (typeof body.status === 'string') {
    const status = body.status.toLowerCase().trim();
    if (status === 'pending') body.status = 'applied';
    if (status === 'reviewed') body.status = 'reviewing';
  }
  return body;
}

async function requireUser(userId) {
  if (!(await userModel.findById(userId))) throw HttpError.notFound(`User ${userId} not found`);
}

async function requireJob(jobId) {
  if (!(await jobPostingModel.findById(jobId))) throw HttpError.notFound(`Job posting ${jobId} not found`);
}

function requiredId(value, field) {
  if (value === undefined || value === null || value === '') {
    throw HttpError.badRequest('Validation failed', [{ field, message: `${field} is required` }]);
  }
  assertUuid(value, field);
  return value;
}

async function listApplications(query, scope = {}, account) {
  const filters = applicationData(query);
  const keys = ['userId', 'jobPostingId'];
  for (const key of keys) if (key in filters) assertUuid(filters[key], key);
  if ('status' in filters) filters.status = validate(filters, { status: EDIT_SCHEMA.status }).status;
  for (const key of keys) {
    const parent = scope[key]?.toLowerCase();
    if (parent && filters[key] && parent !== filters[key]) return [];
    if (parent) filters[key] = parent;
  }
  return applicationModel.findAll({ status: filters.status, userId: filters.userId, jobPostingId: filters.jobPostingId,
    visibleTo: account && account.role !== 'admin' ? account.id : null });
}

async function getApplication(id) {
  const application = await applicationModel.findById(id);
  if (!application) throw HttpError.notFound(`Application ${id} not found`);
  return application;
}

async function listApplicationsOfJob(jobId) {
  await requireJob(jobId);
  return applicationModel.findByJobId(jobId);
}

async function listApplicationsOfUser(userId) {
  await requireUser(userId);
  return applicationModel.findByUserId(userId);
}

/**
 * A user applies to a job. Order of checks: ids present and valid (400),
 * user and job exist (404), not applied before (409), then insert.
 */
async function apply(jobId, body = {}) {
  const userId = requiredId(applicationData(body).userId, 'userId');
  requiredId(jobId, 'jobPostingId');
  const data = validate(applicationData(body), APPLY_SCHEMA);

  await requireUser(userId);
  await requireJob(jobId);
  if (await applicationModel.findByPair(userId, jobId)) throw HttpError.alreadyApplied();

  try {
    const saved = await applicationModel.create({ ...data, userId, jobPostingId: jobId });
    if (!saved) throw HttpError.conflict('This opening cannot accept your application');
    return saved;
  } catch (err) {
    // two identical requests at the same time: the UNIQUE constraint decides
    if (err.code === '23505') throw HttpError.alreadyApplied();
    throw err;
  }
}

/** POST /api/applications: the job is named in the body. */
async function createApplication(input, scope = {}) {
  const data = applicationData(input);
  for (const key of ['userId', 'jobPostingId']) {
    if (!scope[key]) continue;
    if (data[key] !== undefined && data[key] !== scope[key].toLowerCase()) throw HttpError.badRequest('Conflicting ' + key);
    data[key] = scope[key].toLowerCase();
  }
  return apply(requiredId(data.jobPostingId, 'jobPostingId'), data);
}

async function editApplication(id, input, partial = true, account) {
  const current = await getApplication(id);
  const data = applicationData(input);
  for (const field of ['userId', 'jobPostingId']) {
    if (field in data && data[field] !== current[field]) throw HttpError.badRequest('Cannot change ' + field);
  }
  const candidate = account && account.id === current.userId;
  const schema = candidate && !partial ? { coverLetter: EDIT_SCHEMA.coverLetter, resumeUrl: EDIT_SCHEMA.resumeUrl } :
    account && !candidate ? { status: EDIT_SCHEMA.status } : EDIT_SCHEMA;
  const changes = validate(data, schema, { partial });
  if (candidate && !partial && data.status === 'withdrawn') changes.status = 'withdrawn';
  const result = await applicationModel.update(id, changes);
  if (!result) throw HttpError.conflict('Application status changed. Refresh and try again.');
  return result;
}

async function updateStatus(id, body) {
  return editApplication(id, { status: body?.status });
}

async function deleteApplication(id) {
  const application = await getApplication(id);
  await applicationModel.delete(id);
  return application;
}

async function getStatusCounts() {
  return applicationModel.countByStatus();
}

module.exports = {
  STATUSES,
  listApplications,
  getApplication,
  listApplicationsOfJob,
  listApplicationsOfUser,
  apply,
  createApplication,
  updateStatus,
  editApplication,
  deleteApplication,
  getStatusCounts,
};
