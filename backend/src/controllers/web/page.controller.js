const config = require('../../config');

const { paths } = require('../../docs/openapi');
const ENDPOINTS = Object.entries(paths).flatMap(([key, operations]) =>
  Object.entries(operations).filter(([, op]) => op.summary).map(([method, op]) => ({
    path: key.replace(/\{(\w+)\}/g, ':$1'), method: method.toUpperCase(), description: op.summary,
  })));

async function home(req, res) {
  const { rows: [counts] } = await require('../../db/pool').getPool().query(`
    SELECT (SELECT count(*)::int FROM users) AS members,
           (SELECT count(*)::int FROM announcements) AS notices,
           (SELECT count(*)::int FROM job_postings WHERE status = 'active') AS openings,
           (SELECT count(*)::int FROM applications) AS applications`);
  res.render('home', { title: 'Home', active: 'home', counts, endpoints: ENDPOINTS });
}

function about(req, res) {
  res.render('about', {
    title: 'About',
    active: 'about',
    appName: config.appName,
    environment: config.env,
    nodeVersion: process.version,
  });
}

module.exports = { home, about };
