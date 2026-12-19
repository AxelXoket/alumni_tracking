const path = require('path');
const dotenv = require('dotenv');

// Local runs read the shared .env at the repository root; inside Docker the
// variables come from docker-compose instead, so a missing file is fine.
const testing = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
if (!testing) dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '.env') });

function toPort(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : fallback;
}

const env = process.env.NODE_ENV || 'development';

function sessionSettings(values) {
  const production = values.NODE_ENV === 'production';
  if (production && Buffer.byteLength(values.JWT_SECRET?.trim() || '') < 32) {
    throw new Error('Set JWT_SECRET to at least 32 random bytes in production');
  }
  const assigned = values.RENDER === 'true' && values.RENDER_EXTERNAL_URL;
  const url = new URL(values.APP_URL || assigned || 'http://localhost:' + toPort(values.PORT, 3000));
  if (!values.APP_URL && assigned && !url.hostname.endsWith('.onrender.com')) {
    throw Error('Check the assigned Render origin');
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !['http:', 'https:'].includes(url.protocol)) throw Error('Use only the HTTP or HTTPS origin for APP_URL');
  if (production && url.protocol !== 'https:') throw new Error('Set an HTTPS APP_URL in production');
  return {
    secret: values.JWT_SECRET || require('node:crypto').randomBytes(32),
    origin: url.origin, secure: production, duration: 8 * 60 * 60,
  };
}

function databaseSettings(values) {
  const managed = values.DATABASE_URL;
  let settings;
  if (managed) {
    try {
      const uri = new URL(managed);
      const options = [...uri.searchParams];
      if (!['postgres:', 'postgresql:'].includes(uri.protocol) || !uri.hostname || !uri.username ||
          !uri.password || uri.pathname.length < 2 || uri.hash || options.length > 1 ||
          options.some(([key, value]) => key !== 'sslmode' || !['require', 'verify-full'].includes(value))) {
        throw Error();
      }
      settings = { host: uri.hostname.replace(/^\[|\]$/g, ''), port: toPort(uri.port, 5432),
        user: decodeURIComponent(uri.username), password: decodeURIComponent(uri.password),
        database: decodeURIComponent(uri.pathname.slice(1)) };
    } catch {
      throw Error('Check DATABASE_URL and remove conflicting SSL parameters');
    }
  } else {
    settings = {
      host: values.DB_HOST || 'localhost', port: toPort(values.DB_PORT, 5432),
      user: values.DB_USER || 'alumni_app', password: values.DB_PASSWORD,
      database: values.DB_NAME || 'alumni_tracking',
    };
    if (!settings.password) throw Error('Set DB_PASSWORD or DATABASE_URL');
  }
  if (values.DB_SSL && !['true', 'false'].includes(values.DB_SSL)) throw Error('Check DB_SSL');
  if (values.DB_SSL === 'false' && (managed || values.DB_CA)) throw Error('Conflicting DB_SSL settings');
  const secure = managed || values.DB_SSL === 'true' || values.DB_CA;
  settings.ssl = secure ? { rejectUnauthorized: true,
    ...values.DB_CA ? { ca: values.DB_CA.replaceAll('\\n', '\n') } : {} } : false;
  return Object.freeze(settings);
}

function shouldSeed(values) {
  return (values.NODE_ENV || 'development') === 'development' && values.SEED_ON_START === 'true';
}

function shouldImportDemo(values) {
  return values.IMPORT_DEMO === 'true' && !shouldSeed(values);
}

module.exports = Object.freeze({
  databaseSettings, shouldSeed, shouldImportDemo,
  trustedProxies: testing ? false : process.env.TRUST_PROXY || false,
  session: sessionSettings(testing ? { NODE_ENV: 'test' } : process.env),
  sessionSettings,
  env,
  // node --test sets NODE_TEST_CONTEXT in every test process
  isTest: testing,
  isProduction: env === 'production',
  appName: process.env.APP_NAME || 'Alumni Tracking System',
  host: process.env.HOST || '0.0.0.0',
  port: toPort(process.env.PORT, 3000),
  seedOnStart: shouldSeed(process.env),
  importDemo: shouldImportDemo(process.env),
  db: testing ? require('./test-database').testDatabase(process.env) : databaseSettings(process.env),
});
