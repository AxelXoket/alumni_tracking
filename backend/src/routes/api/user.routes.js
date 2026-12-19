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
router.post('/', users.store);
router.get('/:id', users.show);
router.put('/:id', users.replace);
router.patch('/:id', users.update);
router.delete('/:id', users.destroy);
router.use('/:posterId/jobs', require('./job.routes'));
router.use('/:candidateId/applications', require('./application.routes'));

module.exports = router;
