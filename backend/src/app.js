const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { requests } = require('./middleware/requests');
const config = require('./config');
const routes = require('./routes');
const notFound = require('./middleware/not-found');
const errorHandler = require('./middleware/error-handler');

function createApp({ logs, mail, weather, media, production = config.isProduction } = {}) {
  const app = express();
  app.locals.weather = weather || require('./services/weather.service').createWeather({
    enabled: !config.isTest && process.env.CAMPUS_WEATHER !== 'false',
  });
  app.locals.media = media || require('./services/media.service').createMedia(config.isTest ? {} : process.env);
  app.locals.mail = mail || require('./services/mail.service').createMailer(
    config.isTest ? {} : process.env);

  app.set('trust proxy', config.trustedProxies);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.disable('x-powered-by');
  app.use(requests(logs));

  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin' },
      contentSecurityPolicy: {
        directives: {
          // Swagger UI ships an inline style block; everything else is external
          'img-src': ["'self'", 'data:', app.locals.media.prefix].filter(Boolean),
          'style-src': ["'self'", "'unsafe-inline'"],
          // the app is served over plain HTTP on localhost, so do not force HTTPS
          'upgrade-insecure-requests': null,
        },
      },
    }),
  );
  app.use(cors({ origin: config.session.origin, credentials: true }));
  const system = require('./controllers/api/system.controller');
  app.get(['/health', '/api/health'], system.health);
  app.get(['/live', '/api/live'], system.live);
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: config.isProduction ? '1h' : 0 }));

  app.locals.appName = config.appName;
  app.locals.account = null;
  app.locals.csrf = '';
  app.use(require('cookie-parser')());
  app.use(require('./middleware/session').identify);
  app.use(require('./middleware/access').setAccount);
  app.use(require('./routes/auth'));

  app.get(['/404', '/404.html'], (req, res) => {
    const origin = String(req.query.path || '').split('?')[0].slice(0, 200);
    const reason = notFound.hint({ path: origin, method: 'GET' });
    const message = origin ? origin + ' - ' + reason : 'Check the link and try again.';
    res.status(404).render('error', { title: 'Page not found', status: 404, message });
  });
  if (!production) {
    app.get(['/error-test', '/api/error-test'], (req, res, next) => {
      const status = /^5\d\d$/.test(req.query.status) ? Number(req.query.status) : 500;
      next(Object.assign(new Error('Local diagnostic'), { status }));
    });
  }

  app.use('/api/services', require('./routes/services'));
  app.use(routes);
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
