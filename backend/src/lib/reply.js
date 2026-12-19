const { STATUS_CODES } = require('http');
const { routeLabel } = require('../middleware/requests');

/**
 * JSON response helpers.
 *
 * Success responses are the plain resource: a list endpoint returns a JSON
 * array, a single-item endpoint returns the object. List sizes are also sent
 * in the X-Total-Count header.
 *
 * Errors share one flat shape:
 *   { error: "<HTTP reason phrase>", message: "...", details?: [{ field, message }] }
 */
function ok(res, data, status = 200) {
  return res.status(status).json(data);
}

function list(res, items) {
  res.set('X-Total-Count', String(items.length));
  return ok(res, items);
}

function created(res, data) {
  return ok(res, data, 201);
}

function deleted(res, id) {
  if (res.req.get('Prefer')?.split(',').some((value) => value.trim().toLowerCase() === 'return=minimal')) {
    return res.set('Preference-Applied', 'return=minimal').status(204).end();
  }
  return ok(res, { id, deleted: true });
}

function failure(res, status, message, details) {
  const body = {
    error: STATUS_CODES[status] || 'Error', message, status, reason: details?.[0]?.message || message,
    method: res.req.method, path: routeLabel(res.req),
    timestamp: new Date().toISOString(), requestId: res.locals.requestId,
  };
  if (details !== undefined) body.details = details;
  return res.status(status).json(body);
}

module.exports = { ok, list, created, deleted, failure };
