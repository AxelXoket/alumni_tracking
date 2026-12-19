const userService = require('../../services/user.service');
const { listJobsOfUser } = require('../../services/job.service');
const { directoryEntry } = require('../../middleware/access');
const reply = require('../../lib/reply');

/**
 * API controller for users: speaks JSON only (/api/users).
 * The browser pages are served by controllers/web/user.controller.js.
 */

async function index(req, res) {
  reply.list(res, (await userService.listUsers(req.query, req.account)).map((user) => directoryEntry(user, req.account)));
}

async function show(req, res) {
  reply.ok(res, { ...directoryEntry(res.locals.person, req.account), jobs: await listJobsOfUser(req.params.id, req.account) });
}

async function store(req, res) {
  reply.created(res, await userService.createUser(req.body));
}

async function replace(req, res) {
  reply.ok(res, await userService.replaceUser(req.params.id, req.body));
}

async function update(req, res) {
  reply.ok(res, await userService.updateUser(req.params.id, req.body));
}

async function destroy(req, res) {
  const user = await userService.deleteUser(req.params.id, req.account);
  reply.deleted(res, user.id);
}

module.exports = { index, show, store, replace, update, destroy };
