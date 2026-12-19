const { admin, signedIn } = require('../../middleware/session');
const { Router } = require('express');
const users = require('../../controllers/web/user.controller');

const router = Router();

router.use(signedIn);
router.get('/', users.index);
router.post('/', admin, users.create);
router.get('/:userId/jobs', require('../../controllers/web/job.controller').index);
router.post('/:userId/jobs', require('../../middleware/access').poster, require('../../controllers/web/job.controller').postForUser);
router.get('/:userId/applications', require('../../controllers/web/application.controller').index);
router.get('/:id', users.show);
// HTML forms can only send GET/POST, so edit and delete get their own POST routes
router.post('/:id/edit', admin, users.update);
router.post('/:id/delete', admin, users.destroy);

module.exports = router;
