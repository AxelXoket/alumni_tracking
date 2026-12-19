const { directoryEntry } = require('../../middleware/access');
const userService = require('../../services/user.service');
const { flashFrom, formAction } = require('../../lib/web');

/**
 * Web controller for users: renders the EJS views under /users and handles
 * the plain HTML form fallbacks. The JSON API lives in controllers/api.
 */

async function index(req, res) {
  const [users, counts] = await Promise.all([userService.listUsers(res.locals.filters, req.account), userService.getRoleCounts()]);
  res.render('users/index', {
    title: 'Users',
    active: 'users',
    users: users.map((user) => directoryEntry(user, req.account)),
    counts,
    total: users.length,
    roles: userService.ROLES,
    flash: flashFrom(req.query),
    scripts: ['/js/app.js'],
  });
}

async function show(req, res) {
  const user = directoryEntry(await userService.getUser(req.params.id), req.account);
  const [jobs, applications] = await Promise.all([
    require('../../services/job.service').listJobsOfUser(user.id, req.account),
    res.locals.can.manage(user.id) ? require('../../services/application.service').listApplicationsOfUser(user.id) : [],
  ]);
  const impact = res.locals.can.admin ? await userService.deletionImpact(user.id) : 0;
  res.render('users/show', { impact, jobs, applications, title: user.name, active: 'users', user });
}

const create = formAction('/users', (req) => userService.createUser(req.body), 'created');

const update = formAction('/users', (req) => userService.replaceUser(req.params.id, req.body), 'updated');

const destroy = formAction('/users', (req) => userService.deleteUser(req.params.id, req.account), 'deleted');

module.exports = { index, show, create, update, destroy };
