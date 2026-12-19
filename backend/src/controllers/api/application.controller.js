const service = require('../../services/application.service');
const reply = require('../../lib/reply');

function scope(req) {
  const { candidateId, jobId } = req.params;
  return { userId: candidateId, jobPostingId: jobId };
}

async function index(req, res) {
  reply.list(res, await service.listApplications(req.query, scope(req), req.account));
}

function show(req, res) {
  reply.ok(res, res.locals.application);
}

async function store(req, res) {
  reply.created(res, await service.createApplication(req.body, scope(req)));
}

async function replace(req, res) {
  reply.ok(res, await service.editApplication(req.params.id, req.body, false, req.account));
}

async function update(req, res) {
  reply.ok(res, await service.editApplication(req.params.id, req.body, true, req.account));
}

async function destroy(req, res) {
  const item = await service.deleteApplication(req.params.id);
  reply.deleted(res, item.id);
}

module.exports = { index, show, store, replace, update, destroy };
