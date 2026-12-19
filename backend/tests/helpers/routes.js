const { appendFileSync, readFileSync } = require('node:fs');
const { basename, join } = require('node:path');
const assert = require('node:assert/strict');

const groups = [
  ['GET', [
    '/404',
    '/404.html',
    '/api/error-test',
    '/error-test',
    '/api/docs',
    '/api/openapi.json',
    '/api/swagger',
    '/api/swagger.json',
    '/hello',
    '/hello/:id',
    '/sum/:id/:id',
    '/',
    '/about',
    '/announcements/:id',
    '/applications/:id',
    '/home',
    '/jobs/:id',
    '/users/:id',
    '/users/:id/applications',
    '/api/auth/me',
    '/admin',
    '/api/admin/overview',
    '/dashboard',
    '/my-applications',
    '/api/auth/verify-email',
    '/verify-email',
    '/api/services/campus-weather',
    '/api/services/media-status',
    '/api/services/status',
    '/api/health',
    '/api/live',
    '/health',
    '/live',
  ]],
  ['GET POST', [
    '/api/announcements',
    '/api/jobs',
    '/api/users',
    '/api/applications',
    '/api/jobs/:id/applications',
    '/api/users/:id/applications',
    '/api/users/:id/jobs',
    '/api/users/:id/jobs/:id/applications',
    '/announcements',
    '/announcements/:id/edit',
    '/applications',
    '/jobs',
    '/jobs/:id/applications',
    '/jobs/:id/edit',
    '/users',
    '/users/:id/edit',
    '/users/:id/jobs',
    '/login',
    '/logout',
    '/register',
    '/my-jobs',
    '/profile',
    '/forgot-password',
    '/reset-password',
  ]],
  ['DELETE GET PATCH PUT', [
    '/api/announcements/:id',
    '/api/jobs/:id',
    '/api/users/:id',
    '/api/applications/:id',
    '/api/jobs/:id/applications/:id',
    '/api/users/:id/applications/:id',
    '/api/users/:id/jobs/:id',
    '/api/users/:id/jobs/:id/applications/:id',
  ]],
  ['POST', [
    '/announcements/:id/delete',
    '/applications/:id/delete',
    '/applications/:id/edit',
    '/applications/:id/status',
    '/jobs/:id/apply',
    '/jobs/:id/delete',
    '/users/:id/delete',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/register',
    '/admin/jobs/:id/delete',
    '/admin/jobs/:id/status',
    '/admin/users/:id/delete',
    '/admin/users/:id/role',
    '/admin/mail-test',
    '/api/admin/mail-test',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
  ]],
  ['PATCH', [
    '/api/admin/users/:id/role',
  ]],
];
const contract = groups.flatMap(([methods, paths]) => paths.flatMap((path) =>
  methods.split(' ').map((method) => method + ' ' + path))).sort();

function operation(method, url) {
  const path = url.split('?')[0].replace(/\/+$/, '') || '/';
  const parts = path.split('/').map((value, index) => {
    if (index >= 2 && /^\/(hello|sum)\//.test(path)) return ':id';
    return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value) ? ':id' : value;
  });
  return method + ' ' + parts.join('/');
}

function qualifies(name, status, target = '') {
  if (name.endsWith('/error-test')) return status === 500;
  if (/^GET \/404/.test(name)) return status === 404;
  if (/^\/login(?:[/?#]|$)/.test(target)) return name === 'POST /reset-password' && status === 303 && target === '/login';
  return status >= 200 && status < 400 && !/^\/404|[?&]error=/.test(target);
}

function missing(found) {
  return contract.filter((name) => !found.has(name));
}

function record(server) {
  const output = join(process.env.ALUMNI_TEST_DIR, 'routes.jsonl');
  server.prependListener('request', (req, res) => {
    const name = operation(req.method, req.url);
    if (!contract.includes(name)) return;
    res.once('finish', () => {
      const status = res.statusCode;
      const target = res.getHeader('location') || '';
      if (qualifies(name, status, target)) appendFileSync(output, JSON.stringify([name, status, basename(process.argv[1])]) + '\n');
    });
  });
}

function report(folder) {
  const entries = readFileSync(join(folder, 'routes.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const found = new Map(entries.map(([name, code, file]) => [name, code + ' ' + file]));
  assert.equal(new Set(contract).size, 132);
  for (const name of contract) console.log('Route', name, found.get(name) || 'MISSING');
  assert.deepEqual(missing(found), []);
  console.log('Verified HTTP operations:', contract.length);
}

module.exports = { record, report, contract, operation, qualifies, missing };
