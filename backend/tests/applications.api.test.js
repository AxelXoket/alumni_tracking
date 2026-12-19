const { asUser } = require('./helpers/member');
const { describe, it, before, beforeEach, after } = require('node:test');
const { prepareDatabase, resetDatabase, closeDatabase } = require('./helpers/database');
const assert = require('node:assert/strict');
const { member: request } = require('./helpers/member');
const { getPool } = require('../src/db/pool');
const testServer = require('./helpers/server');
const { userModel } = require('../src/models/user.model');
const jobPostingFactory = require('../src/db/factories/job-posting.factory');

const app = testServer();
const ELIF = '6f1c2a8e-3b7d-4c51-9a2e-0d4f8b6c1e01';
const AYSE = '6f1c2a8e-3b7d-4c51-9a2e-0d4f8b6c1e03';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let job, submitter;

before(prepareDatabase);
beforeEach(async () => {
  await resetDatabase();
  submitter = await asUser(app, AYSE);
  job = await jobPostingFactory.create({ userId: ELIF, title: 'Platform Engineer' });
});
after(closeDatabase);

describe('POST /api/jobs/:id/applications (nested, many-to-many)', () => {
  it('creates an application with status applied by default', async () => {
    const res = await submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: AYSE }).expect(201);
    assert.equal(res.body.userId, AYSE);
    assert.equal(res.body.jobPostingId, job.id);
    assert.equal(res.body.status, 'applied');
    assert.equal(res.body.candidate.name, 'Ayşe Demir');
    assert.equal(res.body.job.title, 'Platform Engineer');
  });

  it('returns 409 with the specified body when the user applies twice', async () => {
    await submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: AYSE }).expect(201);
    const res = await submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: AYSE }).expect(409);
    assert.equal(res.body.error, 'Conflict');
    assert.equal(res.body.message, 'User has already applied for this job posting');
    assert.equal(res.body.status, 409);
    assert.equal(res.body.requestId, res.headers['x-request-id']);
  });

  it('is protected by the UNIQUE (user_id, job_posting_id) constraint as well', async () => {
    const results = await Promise.all([
      submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: AYSE }),
      submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: AYSE }),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409]);
  });

  it('uses the session candidate and checks the target and status', async () => {
    await submitter.post(`/api/jobs/${job.id}/applications`).send({}).expect(201);
    await submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: MISSING_ID }).expect(403);
    await submitter.post(`/api/jobs/${MISSING_ID}/applications`).send({ userId: AYSE }).expect(404);
    await submitter
      .post(`/api/jobs/${job.id}/applications`)
      .send({ userId: AYSE, status: 'hired' })
      .expect(400);
  });
});

describe('listing applications', () => {
  beforeEach(async () => {
    await submitter
      .post(`/api/jobs/${job.id}/applications`)
      .send({ userId: AYSE, coverLetter: 'I teach distributed systems.' })
      .expect(201);
  });

  it('GET /api/jobs/:id/applications lists the applications of the job', async () => {
    const res = await request(app).get(`/api/jobs/${job.id}/applications`).expect(200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].coverLetter, 'I teach distributed systems.');
  });

  it('GET /api/users/:id/applications lists the applications of the user', async () => {
    const res = await request(app).get(`/api/users/${AYSE}/applications`).expect(200);
    assert.ok(res.body.some((application) => application.jobPostingId === job.id));
    await request(app).get(`/api/users/${MISSING_ID}/applications`).expect(404);
  });

  it('GET /api/applications lists all and filters by status', async () => {
    const all = await request(app).get('/api/applications').expect(200);
    assert.ok(all.body.length >= 1);
    const applied = await request(app).get('/api/applications?status=applied').expect(200);
    assert.ok(applied.body.every((application) => application.status === 'applied'));
    await request(app).get('/api/applications?status=hired').expect(400);
  });
});

describe('/api/applications', () => {
  it('POST accepts the job in the body and applies the same 409 rule', async () => {
    const body = { userId: AYSE, jobPostingId: job.id };
    await submitter.post('/api/applications').send(body).expect(201);
    const res = await submitter.post('/api/applications').send(body).expect(409);
    assert.equal(res.body.error, 'Conflict');
  });

  it('PATCH changes the status, DELETE withdraws the application', async () => {
    const created = await submitter.post('/api/applications').send({ userId: AYSE, jobId: job.id }).expect(201);
    const id = created.body.id;

    const patched = await request(app).patch(`/api/applications/${id}`).send({ status: 'interview' }).expect(200);
    assert.equal(patched.body.status, 'interview');
    await request(app).patch(`/api/applications/${id}`).send({ status: 'maybe' }).expect(400);

    await request(app).delete(`/api/applications/${id}`).expect(200);
    await request(app).get(`/api/applications/${id}`).expect(404);
  });
});

describe('cascading deletes', () => {
  it('deleting a job deletes its applications', async () => {
    const created = await submitter.post(`/api/jobs/${job.id}/applications`).send({ userId: AYSE }).expect(201);
    await request(app).delete(`/api/jobs/${job.id}`).expect(200);
    await request(app).get(`/api/applications/${created.body.id}`).expect(404);
    const remaining = await getPool().query('SELECT id FROM applications');
    assert.ok(remaining.rowCount > 0);
    assert.ok(!remaining.rows.some((row) => row.id === created.body.id));
  });

  it('deleting a user deletes their applications', async () => {
    const temp = await userModel.create({ name: 'Temp Candidate', email: 'temp.candidate@example.edu', role: 'student' });
    const created = await (await asUser(app, temp.id)).post(`/api/jobs/${job.id}/applications`).send({ userId: temp.id }).expect(201);
    await request(app).delete(`/api/users/${temp.id}`).expect(200);
    await request(app).get(`/api/applications/${created.body.id}`).expect(404);
    const remaining = await getPool().query('SELECT id FROM applications');
    assert.ok(remaining.rowCount > 0);
    assert.ok(!remaining.rows.some((row) => row.id === created.body.id));
    await request(app).get(`/api/jobs/${job.id}`).expect(200);
  });
});
