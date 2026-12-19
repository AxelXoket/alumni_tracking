const { it, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { closeDatabase } = require('./helpers/database');
const config = require('../src/config');
const { getPool } = require('../src/db/pool');
const { migrate, listMigrationFiles } = require('../src/db/migrate');

after(closeDatabase);

it('rolls back an interrupted upgrade and preserves original records on concurrent startup', async (t) => {
  const schema = 'upgrade_' + randomBytes(6).toString('hex');
  await getPool().query('CREATE SCHEMA ' + schema);
  const pool = new Pool({ ...config.db, options: '-c search_path=' + schema });
  t.after(() => pool.end());
  const run = () => migrate({ pool, log: () => {} });
  const rows = async (sql) => (await pool.query(sql)).rows;
  const files = await listMigrationFiles();
  assert.ok(files.length >= 3);
  // Fail at the last statement of migration 003, after its DDL has executed.
  await pool.query(`CREATE TABLE schema_migrations (
    name text PRIMARY KEY CONSTRAINT pause_upgrade CHECK (name NOT LIKE '003%'),
    applied_at timestamptz NOT NULL DEFAULT now())`);
  await assert.rejects(run(), /pause_upgrade/);
  await pool.query(`INSERT INTO users (name, email) VALUES ('Writer', 'writer@example.org'), ('Reader', 'reader@example.org');
    INSERT INTO announcements (title, content, author, category, created_at)
      VALUES ('Notice', 'Wednesday meeting', 'Writer', 'academic', '2026-01-01 22:15:00+00');
    INSERT INTO job_postings (user_id, title, company, location)
      SELECT id, repeat('A', size), 'Lab', repeat('B', width)
      FROM users CROSS JOIN (VALUES (120,100), (121,101), (150,120)) AS cases(size,width) WHERE name='Writer';
    INSERT INTO applications (user_id, job_posting_id, cover_letter)
      SELECT users.id, job_postings.id, 'Test letter' FROM users CROSS JOIN job_postings WHERE name='Reader'`);
  const snapshot = async () => Promise.all([
    'id, name, email, role, department, graduation_year, created_at::text, updated_at::text FROM users',
    'id, title, content, author, category, priority, created_at::text, updated_at::text FROM announcements',
    'id, user_id, title, company, location, work_mode, employment_type, description, created_at::text, updated_at::text FROM job_postings',
    'id, user_id, job_posting_id, status, cover_letter, created_at::text, updated_at::text FROM applications',
  ].map((fields) => rows('SELECT ' + fields + ' ORDER BY id')));
  const baseline = await snapshot();
  assert.deepEqual(baseline.map((items) => items.length), [2, 1, 3, 3]);
  await assert.rejects(run(), /pause_upgrade/);
  await assert.rejects(rows('SELECT city FROM job_postings'), { code: '42703' });
  assert.deepEqual(await snapshot(), baseline);
  await pool.query('ALTER TABLE schema_migrations DROP CONSTRAINT pause_upgrade');
  assert.deepEqual((await Promise.all([run(), run()])).flat(), files.slice(2));
  assert.deepEqual(await run(), []);
  assert.deepEqual(await snapshot(), baseline);
  assert.deepEqual(await rows('SELECT publisher_id FROM announcements'), [{ publisher_id: null }]);
  assert.deepEqual((await rows('SELECT city FROM job_postings')).map((j) => j.city), [null, null, null]);
  assert.equal((await pool.query("UPDATE job_postings SET company='B'")).rowCount, 3);
  await assert.rejects(rows("UPDATE job_postings SET title=repeat('C',121)"), { code: '23514' });
  await assert.rejects(rows(`INSERT INTO job_postings (title, company, user_id)
    SELECT repeat('C',121), 'B', id FROM users`), { code: '23514' });
  assert.equal((await pool.query("UPDATE job_postings SET title=repeat('C',120)")).rowCount, 3);
});
