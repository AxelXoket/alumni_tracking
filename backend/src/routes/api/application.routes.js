const access = require('../../middleware/access');
const { Router } = require('express');
const applications = require('../../controllers/api/application.controller');
const { assertUuid } = require('../../lib/validate');
const { getApplication } = require('../../services/application.service');
const HttpError = require('../../lib/http-error');

const router = Router({ mergeParams: true });

router.use(access.signedIn);
router.param('id', async (req, res, next, id) => {
  assertUuid(id);
  const item = await getApplication(id);
  const { candidateId, jobId } = req.params;
  if ((candidateId && candidateId.toLowerCase() !== item.userId) || (jobId && jobId.toLowerCase() !== item.jobPostingId)) {
    throw HttpError.notFound('Application not found under this resource');
  }
  res.locals.application = item;
  return access.application(req, res, next);
});

router.get('/', (req, res, next) => {
  if (req.params.candidateId) access.allow(access.manages(req.account, req.params.candidateId.toLowerCase()));
  if (req.params.jobId) access.allow(access.manages(req.account, res.locals.job.userId));
  next();
}, applications.index);
router.post('/', access.applicant, applications.store);
router.get('/:id', applications.show);
router.put('/:id', applications.replace);
router.patch('/:id', applications.update);
router.delete('/:id', applications.destroy);

module.exports = router;
