const net = require('node:net');
const dns = require('node:dns');
const dgram = require('node:dgram');
const assert = require('node:assert/strict');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');

const host = '127.0.0.1';
const ports = new Set();
const blocked = () => { throw new Error('Network blocked by local test runner'); };

function allow(server) {
  const address = server.address();
  if (address.address !== host) blocked();
  ports.add(address.port);
  server.once('close', () => ports.delete(address.port));
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = typeof first === 'object' ? first : { port: first, host: args[1] };
  if (options.host !== host || !ports.has(Number(options.port)) || options.path) blocked();
  return connect.apply(this, args);
};

for (const target of [dns, dns.promises]) {
  const lookup = target.lookup;
  target.lookup = function (name, ...args) {
    if (name !== 'localhost' && !net.isIP(name)) blocked();
    return lookup.call(this, name, ...args);
  };
  for (const name of Object.keys(target)) {
    if (name.startsWith('resolve') || name === 'reverse' || name === 'lookupService') target[name] = blocked;
    if (name.startsWith('resolve') || name === 'reverse') target.Resolver.prototype[name] = blocked;
  }
}
for (const method of ['connect', 'send', 'sendto']) dgram.Socket.prototype[method] = blocked;

for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'npm_config_registry', 'PIP_INDEX_URL']) {
  process.env[key] = process.env[key.toLowerCase()] = 'http://127.0.0.1:1';
}
process.env.NO_PROXY = process.env.no_proxy = '';

function verifyIsolation() {
  const udp = dgram.createSocket('udp4');
  const deny = /Network blocked/;
  try {
    assert.throws(() => net.connect(1, host), deny);
    assert.throws(() => net.connect(443, '192.0.2.1'), deny);
    assert.throws(() => dns.lookup('unreachable.invalid', () => {}), deny);
    assert.throws(() => dns.promises.lookup('unreachable.invalid'), deny);
    assert.throws(() => new dns.Resolver().resolve4('unreachable.invalid', () => {}), deny);
    assert.throws(() => new dns.promises.Resolver().resolve4('unreachable.invalid'), deny);
    assert.throws(() => udp.send('test', 1, '192.0.2.1'), deny);
  } finally {
    udp.close();
  }
}

verifyIsolation();
if (process.env.ALUMNI_TEST_PORT) {
  const target = require('../../src/config/test-database').testDatabase(process.env);
  const dir = process.env.ALUMNI_TEST_DIR;
  if (!dir || path.dirname(dir) !== path.resolve(tmpdir()) ||
      !/^alumni-test-[a-zA-Z0-9]{6}$/.test(path.basename(dir))) blocked();
  const read = (file) => readFileSync(path.join(dir, file), 'utf8');
  const state = read('postmaster.pid').split(/\r?\n/);
  if (Number(state[3]) !== target.port || state[7]?.trim() !== 'ready' ||
      !read('postmaster.opts').includes('alumni.run_id=' + process.env.ALUMNI_TEST_ID)) blocked();
  ports.add(target.port);
}
module.exports = { allow, host, ports, verifyIsolation };
