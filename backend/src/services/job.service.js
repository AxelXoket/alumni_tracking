const { jobPostingModel, JOB_STATUSES, WORK_MODES, EMPLOYMENT_TYPES } = require('../models/job-posting.model');
const { userModel } = require('../models/user.model');
const HttpError = require('../lib/http-error');
const { validate, assertUuid, EMAIL_PATTERN, aliases } = require('../lib/validate');

const JOB_SCHEMA = {
  title: { required: true, min: 1, max: 120 },
  company: { required: true, min: 1, max: 150 },
  location: { max: 150 },
  city: { max: 100 },
  requirements: { max: 5000 },
  salary: { max: 100 },
  contactEmail: { max: 255, pattern: EMAIL_PATTERN },
  applicationDeadline: { type: 'date' },
  status: { oneOf: JOB_STATUSES, default: 'active' },
  workMode: { oneOf: WORK_MODES, default: 'onsite' },
  employmentType: { oneOf: EMPLOYMENT_TYPES, default: 'full_time' },
  description: { max: 5000 },
};

async function requireUser(userId) {
  const user = await userModel.findById(userId);
  if (!user) throw HttpError.notFound(`User ${userId} not found`);
  return user;
}

function jobData(input) {
  const data = aliases(input, { user_id: 'userId', postedBy: 'userId', work_mode: 'workMode',
    employment_type: 'employmentType', job_type: 'jobType', application_deadline: 'applicationDeadline',
    contact_email: 'contactEmail' });
  if (!Object.hasOwn(data, 'jobType')) return data;
  if (typeof data.jobType !== 'string' || !data.jobType.trim()) throw HttpError.badRequest('Invalid jobType');
  data.jobType = data.jobType.trim().toLowerCase().replace(/[- ]/g, '_');
  return aliases(data, { jobType: data.jobType === 'remote' ? 'workMode' : 'employmentType' });
}

function parseFilters(input) {
  const data = jobData(input);
  if ('userId' in data) assertUuid(data.userId, 'userId');
  const filters = validate(data, {
    userId: {}, search: {}, company: {}, city: {},
    status: { oneOf: JOB_STATUSES },
    workMode: { oneOf: WORK_MODES },
    employmentType: { oneOf: EMPLOYMENT_TYPES },
  });
  return filters;
}

async function listJobs(query, posterId, account) {
  const filters = parseFilters(query);
  if (posterId && filters.userId && filters.userId !== posterId.toLowerCase()) return [];
  if (posterId) filters.userId = posterId;
  if (account?.role !== 'admin') filters.visibleTo = account?.id || null;
  return jobPostingModel.findAll(filters);
}

async function getJob(id, options) {
  const job = await jobPostingModel.findById(id, options);
  if (!job) throw HttpError.notFound(`Job posting ${id} not found`);
  return job;
}

/** Jobs posted by one user (GET /api/users/:id/jobs). 404 if the user does not exist. */
async function listJobsOfUser(userId, account) {
  await requireUser(userId);
  return listJobs({}, userId, account);
}

/**
 * Creates a job for the given poster. The poster always comes from the
 * caller (the URL in POST /api/users/:id/jobs), never from the request body.
 */
async function createJobForUser(userId, body) {
  await requireUser(userId);
  const data = validate(jobData(body), JOB_SCHEMA);
  return jobPostingModel.create({ ...data, userId });
}

/** POST /api/jobs: here the poster has to be named in the body as userId. */
async function createJob(body = {}) {
  const userId = jobData(body).userId;
  if (userId === undefined || userId === null || userId === '') {
    throw HttpError.badRequest('Validation failed', [{ field: 'userId', message: 'userId is required' }]);
  }
  assertUuid(userId, 'userId');
  return createJobForUser(userId, body);
}

async function replaceJob(id, body) {
  await getJob(id);
  return jobPostingModel.update(id, validate(jobData(body), JOB_SCHEMA));
}

async function updateJob(id, body) {
  await getJob(id);
  return jobPostingModel.update(id, validate(jobData(body), JOB_SCHEMA, { partial: true }));
}

/** Deleting a job also deletes its applications (ON DELETE CASCADE). */
async function deleteJob(id) {
  const job = await getJob(id);
  await jobPostingModel.delete(id);
  return job;
}

module.exports = {
  JOB_STATUSES,
  WORK_MODES,
  EMPLOYMENT_TYPES,
  listJobs,
  getJob,
  listJobsOfUser,
  createJob,
  createJobForUser,
  replaceJob,
  updateJob,
  deleteJob,
};
