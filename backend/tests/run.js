const { ports, host } = require('./helpers/network');
const { assertNoExternalDatabase, testDatabase } = require('../src/config/test-database');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const net = require('node:net');

async function freePort() {
  const server = net.createServer().listen(0, host);
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return String(port);
}

// Windows can retain a handle briefly after the temporary server exits.
async function stopDatabase(server, directory, remove = rm) {
  try {
    await server.stop();
  } catch (error) {
    if (error.code !== 'EBUSY' || error.syscall !== 'rmdir' || error.path !== directory) throw error;
    await remove(directory, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
}

async function main() {
  assertNoExternalDatabase(process.env);
  if (Object.keys(process.env).some((key) => key.startsWith('ALUMNI_TEST_'))) {
    throw new Error('Test coordinates must come from the runner');
  }
  const { default: Postgres } = await import('embedded-postgres');
  const id = randomBytes(12).toString('hex');
  const runDir = await mkdtemp(path.join(tmpdir(), 'alumni-test-'));
  const env = {
    ...process.env, NODE_ENV: 'test',
    ALUMNI_TEST_DIR: runDir,
    ALUMNI_TEST_ID: id, ALUMNI_TEST_PORT: await freePort(),
    ALUMNI_TEST_KEY: randomBytes(24).toString('hex'),
    NODE_OPTIONS: '--require "' + require.resolve('./helpers/network').split(path.sep).join('/') + '"',
  };
  const target = testDatabase(env);
  const server = new Postgres({
    databaseDir: runDir,
    user: target.user, password: target.password, port: target.port,
    authMethod: 'scram-sha-256', persistent: false,
    initdbFlags: ['--encoding=UTF8', '--no-locale', '--no-sync'],
    postgresFlags: ['-h', host, '-k', '', '-F', '-c', 'alumni.run_id=' + id],
    onLog() {},
  });
  await server.initialise();
  await server.start();
  try {
    ports.add(target.port);
    const admin = server.getPgClient('postgres', host);
    await admin.connect();
    try {
      const { rows: [row] } = await admin.query("SELECT current_setting('alumni.run_id') AS marker");
      if (row.marker !== id) throw new Error('Unexpected PostgreSQL instance');
      await admin.query('CREATE DATABASE ' + admin.escapeIdentifier(target.database));
    } finally {
      await admin.end();
    }
    console.log('Runner isolation verified: TCP, DNS, UDP. PostgreSQL ready on port ' + target.port);
    const args = process.argv.slice(2);
    const child = spawn(process.execPath, [
      '--test', '--test-concurrency=1', '--test-reporter=spec',
      ...(args.length ? args : ['tests/**/*.test.js']),
    ], { env, stdio: 'inherit', windowsHide: true });
    const [code] = await once(child, 'exit');
    if (code === 0 && !args.length) require('./helpers/routes').report(runDir);
    process.exitCode = code ?? 1;
  } finally {
    ports.delete(target.port);
    await stopDatabase(server, runDir);
  }
}
if (require.main === module) main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

module.exports = { stopDatabase };
