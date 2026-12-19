const systemService = require('../../services/system.service');
const { ok } = require('../../lib/reply');

async function health(req, res) {
  ok(res, await systemService.getHealth());
}

function hello(req, res) {
  const value = systemService.greet(req.params.name ?? 'World');
  if (!req.params.name || req.accepts(['json', 'text']) === 'text') {
    return res.type('text').send(`Hello, ${value.name}!`);
  }
  ok(res, value);
}

function sum(req, res) {
  const value = systemService.sum(req.params.number1, req.params.number2);
  if (req.accepts(['json', 'text']) === 'text') return res.type('text').send(String(value.result));
  ok(res, value);
}

module.exports = { health, hello, sum };
