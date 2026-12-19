const { randomUUID } = require('node:crypto');
const { appendFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const morgan = require('morgan');
const config = require('../config');

const labels = new Set(('api users announcements jobs applications admin services auth health live hello sum ' +
  '404 404.html home about dashboard profile my-jobs my-applications login logout register verify-email ' +
  'forgot-password reset-password edit delete apply status role overview mail-test campus-weather ' +
  'media-status me docs swagger swagger.json openapi.json error-test css js main.css app.js').split(' '));

function routeLabel(req) {
  const segments = req.originalUrl.split('?')[0].split('/');
  return segments.slice(0, 12).map((part, i) => {
    if (i === 0 || !part) return '';
    if (i > 1 && segments[1] === 'hello') return ':name';
    return labels.has(part) ? part : ':value';
  }).join('/') || '/';
}

async function saveError(entry, directory = path.resolve(__dirname, '../../logs')) {
  const line = JSON.stringify(entry) + '\n';
  if (config.isProduction) return process.stderr.write(line);
  await mkdir(directory, { recursive: true });
  await appendFile(path.join(directory, 'error.logs'), line, { mode: 0o600 });
}

function requests({ access = config.isTest ? null : process.stdout,
  report = config.isTest ? null : saveError, warn = console.error } = {}) {
  const history = [];
  const log = morgan((tokens, req, res) => {
    const status = res.statusCode;
    const record = {
      time: new Date().toISOString(),
      requestId: res.locals.requestId,
      method: req.method,
      route: routeLabel(req),
      status,
      type: status === 204 ? 'empty' : status >= 300 && status < 400 ? 'redirect'
        : (res.getHeader('content-type') || 'unknown').split(';')[0],
      durationMs: Number(tokens['total-time'](req, res)) || 0,
    };
    if (status >= 400 || res.locals.incident) {
      const entry = { ...record, issue: res.locals.incident || 'HTTP_' + status };
      history.unshift(entry);
      if (history.length > 15) history.pop();
      if (report) Promise.resolve().then(() => report(entry)).catch(() => warn('Error log unavailable'));
    }
    return access ? JSON.stringify(record) : null;
  }, { stream: access });
  return (req, res, next) => {
    res.locals.requestId = randomUUID();
    res.set('X-Request-Id', res.locals.requestId);
    req.app.locals.recentErrors = history;
    log(req, res, next);
  };
}

module.exports = { requests, routeLabel, saveError };
