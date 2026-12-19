const { Router } = require('express');
const jobs = require('../../controllers/web/job.controller');

const router = Router();

router.get('/', jobs.index);
router.post('/', jobs.create);
router.get('/:id', jobs.show);
router.get('/:jobId/applications', require('../../controllers/web/application.controller').index);
router.post(['/:id/apply', '/:id/applications'], jobs.apply);
router.post('/:id/delete', jobs.destroy);

module.exports = router;
