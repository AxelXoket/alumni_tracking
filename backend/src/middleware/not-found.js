const HttpError = require('../lib/http-error');
const { wantsHtml } = require('./error-handler');

function hint(req) {
  const path = req.path.replace(/\/+$/, '');
  if (/^\/api\/(users|announcements|jobs|applications)$/.test(path) &&
      ['DELETE', 'PATCH', 'PUT'].includes(req.method)) return 'Include the target ID in the URL.';
  const match = path.match(/^\/api\/(user|announcement|job|application)(?:\/|$)/);
  if (match) return 'Use /api/' + match[1] + 's for this resource.';
  if (/^\/(api\/)?(health|live)$/.test(path) && req.method !== 'GET') return 'Use GET for this endpoint.';
  return 'This route does not exist. Check the paths in /api/docs.';
}

function notFound(req, res, next) {
  if (wantsHtml(req) && req.method === 'GET') {
    res.locals.incident = 'UNKNOWN_PAGE';
    const params = new URLSearchParams({ path: req.path.slice(0, 200), reason: hint(req) });
    return res.redirect(302, '/404?' + params);
  }
  next(HttpError.notFound(hint(req)));
}

module.exports = notFound;
module.exports.hint = hint;
