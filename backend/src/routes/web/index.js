const { Router } = require('express');
const pages = require('../../controllers/web/page.controller');
const userRoutes = require('./user.routes');
const announcementRoutes = require('./announcement.routes');
const jobRoutes = require('./job.routes');
const applicationRoutes = require('./application.routes');

/** Browser pages rendered with EJS. */
const router = Router();

router.get(['/', '/home'], pages.home);
router.get('/index.html', (req, res) => res.redirect('/'));
router.get('/about.html', (req, res) => res.redirect('/about'));

const { fields, editor } = require('../../controllers/web/editor');
router.use((req, res, next) => {
  res.locals.fields = fields;
  res.locals.filters = Object.fromEntries(Object.entries(req.query).filter(([, value]) =>
    typeof value === 'string' && value.trim()));
  next();
});
router.use(require('../portal'));
for (const area of ['users', 'announcements', 'jobs', 'applications']) {
  const render = editor(area);
  const checks = require('../../middleware/access').editorChecks(area);
  router.route(['/' + area + '/new', '/' + area + '/:id/edit']).get(...checks, render).post(...checks, render);
}
router.get('/about', pages.about);

router.use('/users', userRoutes);
router.use('/announcements', announcementRoutes);
router.use('/jobs', jobRoutes);
router.use('/applications', applicationRoutes);

module.exports = router;
