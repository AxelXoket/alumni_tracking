const applicationService = require('../../services/application.service');
const jobService = require('../../services/job.service');
const userService = require('../../services/user.service');
const { flashFrom, formAction } = require('../../lib/web');

/** Web controller for applications: tracking table, new application, status, withdraw. */

async function index(req, res) {
  const { userId, jobId } = req.params;
  if (userId) await userService.getUser(userId);
  if (jobId) await jobService.getJob(jobId);
  const { stage, search } = res.locals.filters;
  const [applications, counts, jobs, users] = await Promise.all([
    applicationService.listApplications(stage ? { status: stage } : {}, { userId, jobPostingId: jobId }),
    applicationService.getStatusCounts(),
    jobService.listJobs(),
    userService.listUsers(),
  ]);
  res.render('applications/index', {
    title: 'Applications',
    active: 'applications',
    applications: search ? applications.filter((item) =>
      [item.job.title, item.job.company, item.candidate.name].some((value) =>
        value.toLowerCase().includes(search.toLowerCase()))) : applications,
    counts,
    jobs,
    users,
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
