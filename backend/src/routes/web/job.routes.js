const access = require('../../middleware/access');
const { Router } = require('express');
const jobs = require('../../controllers/web/job.controller');

const router = Router();

router.get('/', jobs.index);
router.post('/', access.signedIn, access.poster, jobs.create);
router.get('/:id', jobs.show);
router.get('/:jobId/applications', access.signedIn, require('../../controllers/web/application.controller').index);
router.post(['/:id/apply', '/:id/applications'], access.signedIn, access.applicant, jobs.apply);
router.post('/:id/delete', access.signedIn, access.job, jobs.destroy);

module.exports = router;
