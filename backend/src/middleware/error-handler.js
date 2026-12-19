const { failure } = require('../lib/reply');
const HttpError = require('../lib/http-error');
const { STATUS_CODES } = require('node:http');

// JSON endpoints always answer in JSON, even when opened from a browser
const JSON_PREFIXES = ['/api', '/health', '/live', '/hello', '/sum'];

// PostgreSQL error codes that are the client's fault rather than a server bug.
// The services validate first, so these mostly cover races (two requests
// creating the same email at once) and act as a safety net.
const PG_ERRORS = {
  23505: { status: 409, message: 'A record with the same unique value already exists' },
  23503: { status: 409, message: 'The record is referenced by, or refers to, a missing record' },
  23514: { status: 400, message: 'A value is outside the allowed range' },
  '22P02': { status: 400, message: 'A value has an invalid format' },
};

function wantsHtml(req) {
  const isJsonRoute = JSON_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`));
  return !isJsonRoute && !req.xhr && req.query.format !== 'json' && !req.is('json') &&
    req.accepts(['json', 'html']) === 'html';
}

function normalize(err) {
  // body-parser reports malformed JSON with type 'entity.parse.failed'
  if (err.type === 'entity.parse.failed') return { status: 400, message: 'Request body is not valid JSON' };
  if (err.code && PG_ERRORS[err.code]) return PG_ERRORS[err.code];
  const status = err.status || err.statusCode;
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    return { status: 500, message: 'Internal server error' };
  }
  if (status >= 500) return { status, message: 'Internal server error' };
  if (!(err instanceof HttpError)) return { status, message: STATUS_CODES[status] || 'Invalid request' };
  return { status, message: err.message, details: err.details };
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const { status, message, details } = normalize(err);

  if (err.type === 'entity.parse.failed') res.locals.incident = 'INVALID_JSON';

  if (wantsHtml(req)) {
    return res.status(status).render('error', { title: `${status}`, status, message });
  }
  return failure(res, status, message, details);
}

module.exports = errorHandler;
module.exports.wantsHtml = wantsHtml;
