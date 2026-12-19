const { once } = require('node:events');
const config = require('./config');
const createApp = require('./app');
const db = require('./db/pool');
const { migrate } = require('./db/migrate');
const { seed } = require('./db/seed');

async function start({ settings = config, signal } = {}) {
  await migrate({ importDemo: settings.importDemo });
  signal?.throwIfAborted();
  if (settings.seedOnStart) await seed();
  signal?.throwIfAborted();
  const server = createApp().listen(settings.port, settings.host);
  await once(server, 'listening');
  return server;
}

async function stop(server) {
  if (server?.listening) {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
  await db.close();
}

async function main() {
  const controller = new AbortController();
  const starting = start({ signal: controller.signal });
  let closing;
  function shutdown() {
    if (closing) return closing;
    controller.abort();
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    closing = starting.catch(() => null).then(stop).catch(() => {
      console.error('Shutdown failed');
      process.exitCode = 1;
    });
    return closing;
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  try {
    const server = await starting;
    if (!controller.signal.aborted) console.log(config.appName + ' listening on port ' + server.address().port);
  } catch (error) {
    if (!controller.signal.aborted) {
      console.error('Startup failed', error.code || error.name);
      process.exitCode = 1;
    }
    await shutdown();
  }
}

if (require.main === module) main();
module.exports = { start, stop };
