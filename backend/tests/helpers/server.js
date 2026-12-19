const { before, after } = require('node:test');
const { once } = require('node:events');
const http = require('node:http');
const createApp = require('../../src/app');
const { allow, host } = require('./network');

module.exports = function testServer(options) {
  const server = http.createServer(createApp(options));
  require('./routes').record(server);
  before(async () => {
    server.listen(0, host);
    await once(server, 'listening');
    allow(server);
  });
  after(async () => {
    if (server.listening) {
      server.close();
      await once(server, 'close');
    }
  });
  return server;
};
