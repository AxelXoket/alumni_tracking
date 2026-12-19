const access = require('../../middleware/access');
const { Router } = require('express');
const applications = require('../../controllers/web/application.controller');

const router = Router();

router.use(access.signedIn);
router.get('/', applications.index);
router.get('/:id', access.application, applications.show);
router.post('/', access.applicant, applications.create);
router.post('/:id/status', access.application, applications.updateStatus);
router.post('/:id/delete', require('../../middleware/session').admin, applications.destroy);

module.exports = router;
