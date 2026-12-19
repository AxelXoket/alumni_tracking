const HttpError = require('../lib/http-error');
const { signedIn } = require('./session');
const { getJob } = require('../services/job.service');
const { getAnnouncement } = require('../services/announcement.service');
const { getApplication } = require('../services/application.service');
const { aliases } = require('../lib/validate');

const isAdmin = (account) => account?.role === 'admin';
const manages = (account, id) => !!account && (isAdmin(account) || account.id === id);
const canPublish = (account) => ['faculty', 'admin'].includes(account?.role);
const canEditNotice = (account, item) => canPublish(account) && manages(account, item.publisherId);
const canReview = (account, item) => account?.id !== item.userId && manages(account, item.job.userId);
const canRead = (account, item) => account?.id === item.userId || canReview(account, item);
const canWithdraw = (account, item) => account?.id === item.userId && ['applied', 'reviewing', 'interview'].includes(item.status);
const isOpen = (job) => job.status === 'active' && (!job.applicationDeadline || job.applicationDeadline >=
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date()));

function allow(condition) {
  if (!condition) throw new HttpError(403, 'Access denied');
}

function directoryEntry(user, account) {
  if (manages(account, user.id)) return user;
  const { id, name, department, graduationYear, role, company, jobTitle, avatarUrl, isAlumni } = user;
  return { id, name, department, graduationYear, role, company, jobTitle, avatarUrl, isAlumni };
}

function setAccount(req, res, next) {
  const account = req.account;
  res.locals.can = {
    admin: isAdmin(account), publish: canPublish(account), manage: (id) => manages(account, id),
    notice: (item) => canEditNotice(account, item), review: (item) => canReview(account, item),
    withdraw: (item) => canWithdraw(account, item), apply: (job) => account && account.id !== job.userId && isOpen(job),
  };
  next();
}

function requireApplicationAccess(req, item) {
  allow(canRead(req.account, item));
  if (req.method === 'DELETE') return allow(isAdmin(req.account));
  if (!['PATCH', 'PUT', 'POST'].includes(req.method)) return;
  const body = req.body || {};
  if ('status' in body) {
    const status = String(body.status).trim().toLowerCase();
    if (status === 'withdrawn') allow(canWithdraw(req.account, item));
    else {
      allow(canReview(req.account, item));
      if (item.status === 'withdrawn') throw HttpError.conflict('Application already withdrawn');
    }
  }
  if (['coverLetter', 'cover_letter', 'coverNote', 'resumeUrl', 'resume_url'].some((name) => name in body)) {
    allow(req.account.id === item.userId);
  }
}

function applicant(req, res, next) {
  const data = aliases(req.body, { user_id: 'userId' });
  allow(!req.params.candidateId || req.params.candidateId.toLowerCase() === req.account.id);
  allow(!('userId' in data) || data.userId === req.account.id);
  req.body = { ...data, userId: req.account.id };
  next();
}

function poster(req, res, next) {
  const data = aliases(req.body, { user_id: 'userId', postedBy: 'userId' });
  const parent = req.params.posterId || req.params.userId;
  if (parent && 'userId' in data && data.userId !== parent.toLowerCase()) {
    throw HttpError.badRequest('The publisher must match the account in the URL');
  }
  const target = parent || data.userId || req.account.id;
  allow(manages(req.account, typeof target === 'string' ? target.toLowerCase() : target));
  req.body = { ...data, userId: target };
  next();
}

function checkUserFields(req, res, next) {
  const body = req.body || {};
  if ('role' in body || 'emailVerified' in body || 'email_verified' in body) {
    throw new HttpError(403, 'Use the administration page to manage roles');
  }
  next();
}

async function notice(req, res, next) {
  allow(canPublish(req.account));
  if (req.params.id) allow(canEditNotice(req.account, await getAnnouncement(req.params.id)));
  next();
}

async function job(req, res, next) {
  const item = res.locals.job || await getJob(req.params.id);
  allow(manages(req.account, item.userId));
  next();
}

async function application(req, res, next) {
  const item = res.locals.application || await getApplication(req.params.id);
  requireApplicationAccess(req, item);
  next();
}

function editorChecks(area) {
  const check = async (req, res, next) => {
    if (area === 'users') {
      allow(isAdmin(req.account));
      if (req.params.id && req.method === 'POST') return checkUserFields(req, res, next);
    }
    if (area === 'announcements') return notice(req, res, next);
    if (area === 'jobs' && req.params.id) return job(req, res, next);
    if (area === 'applications' && req.params.id) {
      const item = await getApplication(req.params.id);
      allow(item.userId === req.account.id);
      return application(req, res, next);
    }
    if (req.method === 'POST' && !req.params.id) {
      if (area === 'jobs') return poster(req, res, next);
      if (area === 'applications') return applicant(req, res, next);
    }
    next();
  };
  return [signedIn, check];
}

module.exports = { isAdmin, manages, canRead, isOpen, allow, directoryEntry, setAccount, editorChecks,
  applicant, poster, notice, job, application, checkUserFields, signedIn };
