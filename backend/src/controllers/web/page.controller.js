const config = require('../../config');

const { paths } = require('../../docs/openapi');
const ENDPOINTS = Object.entries(paths).flatMap(([key, operations]) =>
  Object.entries(operations).filter(([, op]) => op.summary).map(([method, op]) => ({
    path: key.replace(/\{(\w+)\}/g, ':$1'), method: method.toUpperCase(), description: op.summary,
  })));

function home(req, res) {
  res.render('home', { title: 'Home', active: 'home', endpoints: ENDPOINTS });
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
