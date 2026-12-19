const jobService = require('../../services/job.service');
const reply = require('../../lib/reply');

/** API controller for job postings, including the nested routes. */

async function index(req, res) {
  reply.list(res, await jobService.listJobs(req.query, req.params.posterId, req.account));
}

async function show(req, res) {
  reply.ok(res, res.locals.job);
}

async function store(req, res) {
  const { posterId } = req.params;
  const item = posterId ? await jobService.createJobForUser(posterId, req.body) : await jobService.createJob(req.body);
  reply.created(res, item);
}

async function replace(req, res) {
  reply.ok(res, await jobService.replaceJob(req.params.id, req.body));
}

async function update(req, res) {
  reply.ok(res, await jobService.updateJob(req.params.id, req.body));
}

async function destroy(req, res) {
  const job = await jobService.deleteJob(req.params.id);
  reply.deleted(res, job.id);
}

module.exports = { index, show, store, replace, update, destroy };
