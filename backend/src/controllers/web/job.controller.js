const jobService = require('../../services/job.service');
const applicationService = require('../../services/application.service');
const userService = require('../../services/user.service');
const { flashFrom, formAction } = require('../../lib/web');

/** Web controller for job postings: list, detail, post, apply and delete. */

async function index(req, res) {
  if (req.params.userId) await userService.getUser(req.params.userId);
  const [jobs, users] = await Promise.all([jobService.listJobs({ ...res.locals.filters, status: res.locals.filters.state }, req.params.userId, req.account), res.locals.can.admin && !res.locals.personal ? userService.listUsers() : [req.account].filter(Boolean)]);
  res.render('jobs/index', {
    personal: !!res.locals.personal, title: res.locals.personal ? 'My jobs' : 'Jobs',
    active: 'jobs',
    jobs,
    users,
    stats: {
      total: jobs.filter((job) => job.status === 'active').length,
      flexible: jobs.filter((job) => job.workMode !== 'onsite').length,
      companies: new Set(jobs.map((job) => job.company.toLowerCase())).size,
      applications: jobs.reduce((sum, job) => sum + job.applicationCount, 0),
    },
    workModes: jobService.WORK_MODES,
    employmentTypes: jobService.EMPLOYMENT_TYPES,
    statuses: applicationService.STATUSES,
    flash: flashFrom(req.query),
    scripts: ['/js/app.js'],
  });
}

async function show(req, res) {
  const job = await jobService.getJob(req.params.id);
  if (job.status !== 'active' && !res.locals.can.manage(job.userId)) {
    throw require('../../lib/http-error').notFound('Job not found');
  }
  const applications = res.locals.can.manage(job.userId) ? await applicationService.listApplicationsOfJob(job.id) : [];
  const applied = req.account && await require('../../models/application.model').applicationModel.findByPair(req.account.id, job.id);
  res.render('jobs/show', {
    title: job.title,
    active: 'jobs',
    job,
    draft: req.body || {},
    problem: res.locals.problem,
    applications,
    candidates: res.locals.can.apply(job) && !applied ? [req.account] : [],
    applied,
    flash: flashFrom(req.query),
    scripts: ['/js/app.js'],
  });
}

const create = formAction('/jobs', (req) => jobService.createJob(req.body), 'created');

const destroy = formAction('/jobs', (req) => jobService.deleteJob(req.params.id), 'deleted');

const apply = formAction(
  (req) => `/jobs/${encodeURIComponent(req.params.id)}`,
  (req) => applicationService.createApplication(req.body, { jobPostingId: req.params.id }),
  'applied',
  show,
);

const postForUser = formAction('/jobs', (req) => jobService.createJobForUser(req.params.userId, req.body), 'created');

module.exports = { postForUser, index, show, create, destroy, apply };
