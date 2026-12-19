const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');
const openapi = require('../../docs/openapi');
const system = require('../../controllers/api/system.controller');
const userRoutes = require('./user.routes');
const announcementRoutes = require('./announcement.routes');
const jobRoutes = require('./job.routes');
const applicationRoutes = require('./application.routes');

/** JSON endpoints. Lists answer with plain arrays, single resources with plain objects. */
const { assertUuid } = require('../../lib/validate');
const router = Router();

router.all(['/api/users', '/api/jobs', '/api/applications', '/api/announcements'], (req, res, next) => {
  if (['DELETE', 'PUT', 'PATCH'].includes(req.method)) return require('../../middleware/not-found')(req, res, next);
  next();
});

// Validate all identifiers before looking up a parent, including a missing one.
router.use(['/api/users', '/api/announcements', '/api/jobs', '/api/applications'], (req, res, next) => {
  const parts = req.path.split('/');
  for (let index = 1; index < parts.length; index += 2) {
    if (!parts[index]) continue;
    let value;
    try { value = decodeURIComponent(parts[index]); } catch { value = ''; }
    assertUuid(value);
  }
  next();
});

router.get('/health', system.health);
router.get('/api/health', system.health);
router.get(['/hello', '/hello/:name'], system.hello);
router.get('/sum/:number1/:number2', system.sum);

router.use('/api/users', userRoutes);
router.use('/api/announcements', announcementRoutes);
router.use('/api/jobs', jobRoutes);
router.use('/api/applications', applicationRoutes);

router.get(['/api/openapi.json', '/api/swagger.json'], (req, res) => res.json(openapi));
router.use(['/api/docs', '/api/swagger'], swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'Alumni Tracking API' }));

module.exports = router;
