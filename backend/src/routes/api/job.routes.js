const access = require('../../middleware/access');
const { Router } = require('express');
const jobs = require('../../controllers/api/job.controller');
const applications = require('./application.routes');
const { getJob } = require('../../services/job.service');
const { assertUuid } = require('../../lib/validate');
const HttpError = require('../../lib/http-error');

const router = Router({ mergeParams: true });

async function loadJob(req, res, next, id) {
  assertUuid(id, 'jobId');
  const job = await getJob(id);
  if (req.params.posterId && req.params.posterId.toLowerCase() !== job.userId) {
    throw HttpError.notFound('Job posting not found for this user');
  }
  if (job.status !== 'active' && !access.manages(req.account, job.userId)) throw HttpError.notFound('Job not found');
  res.locals.job = job;
  next();
}

router.param('id', loadJob);
router.param('jobId', loadJob);
router.get('/', jobs.index);
router.post('/', access.signedIn, access.poster, jobs.store);
router.get('/:id', jobs.show);
router.put('/:id', access.signedIn, access.job, jobs.replace);
router.patch('/:id', access.signedIn, access.job, jobs.update);
router.delete('/:id', access.signedIn, access.job, jobs.destroy);
router.use('/:jobId/applications', applications);

module.exports = router;
