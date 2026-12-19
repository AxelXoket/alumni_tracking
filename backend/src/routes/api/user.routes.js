const { admin } = require('../../middleware/session');
const { Router } = require('express');
const users = require('../../controllers/api/user.controller');
const { getUser } = require('../../services/user.service');
const { assertUuid } = require('../../lib/validate');

const router = Router();

async function loadUser(req, res, next, id) {
  assertUuid(id, 'userId');
  res.locals.person = await getUser(id);
  next();
}

router.param('id', loadUser);
router.param('posterId', loadUser);
router.param('candidateId', loadUser);
router.get('/', users.index);
router.post('/', admin, users.store);
router.get('/:id', users.show);
router.put('/:id', admin, users.replace);
router.patch('/:id', admin, users.update);
router.delete('/:id', admin, users.destroy);
router.use('/:posterId/jobs', require('./job.routes'));
router.use('/:candidateId/applications', require('./application.routes'));

module.exports = router;
