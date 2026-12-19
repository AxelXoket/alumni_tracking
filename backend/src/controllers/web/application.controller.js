const applicationService = require('../../services/application.service');
const jobService = require('../../services/job.service');
const userService = require('../../services/user.service');
const { flashFrom, formAction } = require('../../lib/web');

/** Web controller for applications: tracking table, new application, status, withdraw. */

async function index(req, res) {
  const { userId, jobId } = req.params;
  const { allow } = require('../../middleware/access');
  if (userId) allow(res.locals.can.manage((await userService.getUser(userId)).id));
  if (jobId) allow(res.locals.can.manage((await jobService.getJob(jobId)).userId));
  const { stage, search } = res.locals.filters;
  const applications = await applicationService.listApplications(stage ? { status: stage } : {},
    { userId, jobPostingId: jobId }, req.account);
  const counts = Object.fromEntries(applicationService.STATUSES.map((status) =>
    [status, applications.filter((item) => item.status === status).length]));
  const jobs = await jobService.listJobs();
  res.render('applications/index', {
    personal: !!res.locals.personal, title: res.locals.personal ? 'My applications' : 'Applications',
    active: 'applications',
    applications: search ? applications.filter((item) =>
      [item.job.title, item.job.company, item.candidate.name].some((value) =>
        value.toLowerCase().includes(search.toLowerCase()))) : applications,
    counts,
    jobs,
    users: [req.account],
    statuses: applicationService.STATUSES,
    flash: flashFrom(req.query),
    scripts: ['/js/app.js'],
  });
}

const create = formAction('/applications', (req) => applicationService.createApplication(req.body), 'applied');

const updateStatus = formAction(
  '/applications',
  (req) => applicationService.updateStatus(req.params.id, req.body),
  'updated',
);

const destroy = formAction(
  '/applications',
  (req) => applicationService.deleteApplication(req.params.id),
  'deleted',
);

async function show(req, res) {
  const application = await applicationService.getApplication(req.params.id);
  res.render('applications/show', { active: 'applications', title: 'Application', application, statuses: applicationService.STATUSES });
}

module.exports = { show, index, create, updateStatus, destroy };
