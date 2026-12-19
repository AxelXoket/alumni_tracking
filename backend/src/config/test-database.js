function assertNoExternalDatabase(env) {
  if (Object.keys(env).some((key) => /^(?:PG[A-Z_]+|DB_.*|DATABASE_URL|TEST_DB_.*)$/i.test(key))) {
    throw new Error('Remove external database settings before starting the test runner');
  }
}

function testDatabase(env) {
  assertNoExternalDatabase(env);
  const { ALUMNI_TEST_ID: id, ALUMNI_TEST_PORT: raw, ALUMNI_TEST_KEY: password } = env;
  const port = Number(raw);
  if (!/^[a-f0-9]{24}$/.test(id || '') || !/^[a-f0-9]{48}$/.test(password || '') ||
      !Number.isInteger(port) || String(port) !== raw || port < 1024 || port > 65535 || port === 5432) {
    throw new Error('Missing isolated database. Run npm test.');
  }
  const host = '127.0.0.1';
  const user = 'runner_' + id;
  const database = 'alumni_test_' + id;
  async function onConnect(client) {
    const { rows: [row] } = await client.query(`
      SELECT current_database() AS db, current_user AS role, inet_server_addr() AS host,
             inet_server_port() AS port, current_setting('alumni.run_id', true) AS marker`);
    if (!row || row.db !== database || row.role !== user || row.host !== host ||
        row.port !== port || row.marker !== id) {
      throw new Error('Refusing unverified test database');
    }
  }
  return Object.freeze({ host, port, database, user, password, ssl: false, onConnect });
}

module.exports = { testDatabase, assertNoExternalDatabase };
