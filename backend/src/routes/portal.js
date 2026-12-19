const { Router } = require('express');
const users = require('../services/user.service');
const jobs = require('../services/job.service');
const notices = require('../services/announcement.service');
const applications = require('../services/application.service');
const jobPages = require('../controllers/web/job.controller');
const applicationPages = require('../controllers/web/application.controller');
const { signedIn, admin } = require('../middleware/session');
const { fields } = require('../controllers/web/editor');
const { flashFrom, errorText } = require('../lib/web');
const { validate, assertUuid } = require('../lib/validate');
const { getPool } = require('../db/pool');
const HttpError = require('../lib/http-error');

const router = Router();
router.get('/dashboard', signedIn, async (req, res) => {
  const id = req.account.id;
  const [postings, sent, news, campus] = await Promise.all([
    jobs.listJobs({}, id, req.account), applications.listApplicationsOfUser(id), notices.latest(), req.app.locals.weather.read(),
  ]);
  const verification = req.cookies.alumni_mail;
  if (verification) res.clearCookie('alumni_mail', require('../middleware/session').cookieOptions);
  res.render('dashboard', { active: 'dashboard', title: 'Dashboard', verification, postings, sent, news, campus });
});

router.use(['/my-jobs', '/my-applications'], signedIn);
function personal(req, res, next) {
  req.params.userId = req.account.id;
  res.locals.personal = true;
  next();
}
router.get('/my-jobs', personal, jobPages.index);
router.post('/my-jobs', personal, require('../middleware/access').poster, async (req, res) => {
  await jobs.createJobForUser(req.account.id, req.body);
  res.redirect(303, '/my-jobs?status=created');
});
router.get('/my-applications', personal, applicationPages.index);

const profileKeys = ['name', 'department', 'graduationYear', 'company', 'jobTitle', 'bio', 'isAlumni'];
const profileSchema = Object.fromEntries(profileKeys.map((key) => [key, users.USER_SCHEMA[key]]));
profileSchema.avatarUrl = { type: 'https', max: 500 };
function profile(req, res, error) {
  res.render('profile', { active: 'profile', title: 'Profile', flash: flashFrom(req.query),
    controls: fields('users', true).filter(([key]) => profileKeys.includes(key)),
    problem: error && errorText(error), values: { ...req.account, ...req.body } });
}

router.get('/profile', signedIn, (req, res) => profile(req, res));
router.post('/profile', signedIn, async (req, res) => {
  try {
    if (Object.keys(req.body).some((key) => !Object.hasOwn(profileSchema, key) && key !== '_csrf')) {
      throw new HttpError(403, 'Only profile fields may be changed');
    }
    const data = validate(req.body, profileSchema, { partial: true });
    await users.updateProfile(req.account.id, data, req.app.locals.media);
    res.redirect(303, '/profile?status=updated');
  } catch (error) {
    if (!(error instanceof HttpError) || ![400, 502, 503].includes(error.status)) throw error;
    res.status(error.status);
    profile(req, res, error);
  }
});

async function overview(req) {
  const { rows: [counts] } = await getPool().query(`
    SELECT count(*)::int AS members, count(*) FILTER (WHERE role='admin')::int AS administrators,
      count(*) FILTER (WHERE COALESCE(is_alumni, role='alumni'))::int AS alumni,
      (SELECT count(*)::int FROM announcements) AS announcements,
      (SELECT count(*)::int FROM job_postings) AS jobs,
      (SELECT count(*)::int FROM applications) AS applications FROM users`);
  const people = (await users.listUsers()).map(({ id, name, role, emailVerified, isAlumni }) =>
    ({ id, name, role, emailVerified, isAlumni }));
  return { counts, users: people, mail: req.app.locals.mail.summary(), errors: req.app.locals.recentErrors.slice(0, 15) };
}

router.get('/api/admin/overview', admin, async (req, res) => res.json(await overview(req)));
router.get('/admin', admin, async (req, res) => {
  const [data, campus] = await Promise.all([overview(req), req.app.locals.weather.read()]);
  res.render('admin', { ...data, campus, title: 'Administration', active: 'admin', flash: flashFrom(req.query),
    jobs: await jobs.listJobs({}, null, req.account), roles: users.ROLES, states: jobs.JOB_STATUSES });
});

router.post(['/admin/mail-test', '/api/admin/mail-test'], admin, async (req, res) => {
  const status = await req.app.locals.mail.test(req.body);
  if (req.path.startsWith('/api/')) {
    return res.status(['failed', 'unavailable'].includes(status) ? 503 : 200).json({ status });
  }
  res.redirect(303, '/admin#mail');
});

async function role(req, res) {
  assertUuid(req.params.id);
  const updated = await users.changeRole(req.params.id, req.body, req.account);
  if (req.method === 'PATCH') return res.json(updated);
  res.redirect(303, '/admin?status=updated');
}
router.patch('/api/admin/users/:id/role', admin, role);
router.post('/admin/users/:id/role', admin, role);
router.post('/admin/users/:id/delete', admin, async (req, res) => {
  await users.deleteUser(req.params.id, req.account);
  res.redirect(303, '/admin?status=deleted');
});
router.post('/admin/jobs/:id/status', admin, async (req, res) => {
  await jobs.updateJob(req.params.id, { status: req.body.status });
  res.redirect(303, '/admin?status=updated');
});
router.post('/admin/jobs/:id/delete', admin, async (req, res) => {
  await jobs.deleteJob(req.params.id);
  res.redirect(303, '/admin?status=deleted');
});
module.exports = router;
