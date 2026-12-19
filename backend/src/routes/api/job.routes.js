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
  res.locals.job = job;
  next();
}

router.param('id', loadJob);
router.param('jobId', loadJob);
router.get('/', jobs.index);
router.post('/', jobs.store);
router.get('/:id', jobs.show);
router.put('/:id', jobs.replace);
router.patch('/:id', jobs.update);
router.delete('/:id', jobs.destroy);
router.use('/:jobId/applications', applications);

module.exports = router;
