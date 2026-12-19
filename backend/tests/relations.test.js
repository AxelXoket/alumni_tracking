const { asUser } = require('./helpers/member');
const { it, before, after } = require('node:test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { member: request } = require('./helpers/member');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const testServer = require('./helpers/server');
const { userModel } = require('../src/models/user.model');
const { jobPostingModel } = require('../src/models/job-posting.model');

const app = testServer();
let submitter, poster, candidate, job, otherJob;
before(async () => {
  await prepareDatabase();
  [poster, candidate] = await Promise.all(['Poster', 'Applicant'].map((name) =>
    userModel.create({ name, email: name + '@example.org' })));
  submitter = await asUser(app, candidate.id);
  [job, otherJob] = await Promise.all(['First', 'Second'].map((title) =>
    jobPostingModel.create({ userId: poster.id, title, company: 'Research' })));
});
after(closeDatabase);

it('serves text utilities and a consistent API contract', async () => {
  await request(app).get('/hello').expect(200, 'Hello, World!');
  await request(app).get('/hello/Guest').accept('text').expect(200, 'Hello, Guest!');
  await request(app).get('/sum/1.3/2.7').accept('text').expect(200, '4');
  await request(app).get('/sum/no/3').accept('text').expect(400);
  const { body: spec } = await request(app).get('/api/swagger.json').expect(200);
  const first = await request(app).get('/api/openapi.json').expect(200);
  assert.deepEqual(spec, first.body);
  await request(app).get('/api/swagger/').expect(200).expect(/swagger-ui/);
  for (const key of ['/api/applications', '/api/jobs/{id}/applications', '/api/users/{id}/applications',
    '/api/users/{userId}/jobs/{jobId}/applications', '/api/users/{id}/jobs']) {
    assert.ok(spec.paths[key].post.responses[201]);
    const detail = key.replace('/users/{id}', '/users/{userId}').replace('/jobs/{id}', '/jobs/{jobId}') + '/{id}';
    for (const method of ['get', 'put', 'patch', 'delete']) assert.ok(spec.paths[detail][method].responses[200]);
    assert.ok(spec.paths[detail].delete.responses[204]);
  }
  for (const [path, item] of Object.entries(spec.paths)) {
    const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const op of Object.values(item).filter((operation) => operation.responses)) {
      const params = [...(item.parameters || []), ...(op.parameters || [])];
      assert.deepEqual(params.filter((p) => p.in === 'path').map((p) => p.name), names);
    }
  }
});

it('checks every job parent before reading or changing a job', async () => {
  const path = '/api/users/' + poster.id + '/jobs';
  const { body: person } = await request(app).get('/api/users/' + poster.id).expect(200);
  assert.deepEqual(person.jobs.map((item) => item.id).sort(), [job.id, otherJob.id].sort());
  assert.deepEqual((await request(app).get('/api/users/' + candidate.id)).body.jobs, []);
  await request(app).get('/api/users/' + randomUUID() + '/jobs/bad').expect(400);
  await request(app).get('/api/users/' + randomUUID() + '/jobs/' + job.id).expect(404);
  const invalid = '/api/users/' + candidate.id + '/jobs/' + job.id;
  for (const method of ['get', 'put', 'patch', 'delete']) await request(app)[method](invalid).expect(404);
  assert.deepEqual((await request(app).get(path + '/' + job.id)).body, job);
  const data = { title: 'One', company: 'Shop' };
  const { body } = await request(app).post('/api/jobs').send({ ...data, postedBy: poster.id }).expect(201);
  const detail = path + '/' + body.id;
  await request(app).patch(detail).send({ city: 'Izmir' }).expect(200);
  const updated = await request(app).put(detail).send(data).expect(200);
  assert.equal(updated.body.city, null);
  await request(app).delete(detail).set('Prefer', 'return=minimal').expect(204, '');
  await request(app).get('/api/jobs/' + body.id).expect(404);
});

it('rejects wrong candidate, job or publisher without changing the application', async () => {
  const parent = '/api/users/' + poster.id + '/jobs/' + job.id + '/applications';
  const data = { user_id: candidate.id, coverNote: 'First' };
  const created = await submitter.post(parent).send(data).expect(201);
  let id = created.body.id;
  const root = '/api/applications/' + id;
  const applicant = '/api/users/' + candidate.id + '/applications';
  const target = '/api/jobs/' + job.id + '/applications';
  await submitter.post(applicant).send({ jobId: job.id }).expect(409);
  await submitter.post(target).send({ ...data, jobId: otherJob.id }).expect(400);
  await submitter.post(parent.replace(poster.id, candidate.id)).send(data).expect(404);
  for (const bad of [parent.replace(poster.id, candidate.id), applicant.replace(candidate.id, poster.id),
    parent.replace(job.id, otherJob.id), target.replace(job.id, otherJob.id)]) {
    for (const method of ['get', 'put', 'patch', 'delete']) await request(app)[method](bad + '/' + id).expect(404);
  }
  assert.deepEqual((await request(app).get(root).expect(200)).body, created.body);
  for (const path of [parent, applicant, target]) {
    const base = path + '/' + id;
    assert.deepEqual((await request(app).get(path).expect(200)).body.map((a) => a.id), [id]);
    assert.equal((await request(app).get(base).expect(200)).body.id, id);
    await submitter.patch(base).send({ coverNote: 'Update' }).expect(200);
    await request(app).put(base).send({ coverNote: 'Update' }).expect(403);
    const replacement = await request(app).put(base).send({ status: 'Reviewed' }).expect(200);
    assert.equal(replacement.body.coverLetter, 'Update');
    const edited = await submitter.put(base).send({ resumeUrl: 'https://example.org/cv' }).expect(200);
    assert.equal(edited.body.coverLetter, null);
  }
  for (const path of [applicant, target, parent]) {
    await request(app).delete(path + '/' + id).set('Prefer', 'return=minimal').expect(204, '');
    await request(app).get('/api/applications/' + id).expect(404);
    if (path !== parent) {
      const result = await submitter.post(path).send({ ...data, job_posting_id: job.id }).expect(201);
      id = result.body.id;
    }
  }
});

it('intersects application filters and rejects conflicting identifiers', async () => {
  const path = '/api/applications';
  const payload = { userId: candidate.id, jobPostingId: otherJob.id };
  await submitter.post(path).send({ ...payload, jobId: job.id }).expect(400);
  const { body } = await submitter.post(path).send(payload).expect(201);
  await request(app).put(path + '/' + body.id).send({ status: 'interview' }).expect(200);
  const filter = { user_id: candidate.id, jobId: otherJob.id, status: 'interview' };
  for (const diff of [{}, { user_id: poster.id }, { jobId: job.id }, { status: 'Pending' }]) {
    const result = await request(app).get(path).query({ ...filter, ...diff }).expect(200);
    assert.deepEqual(result.body.map((v) => v.id), Object.keys(diff).length ? [] : [body.id]);
  }
  await request(app).get(path).query({ ...filter, userId: poster.id }).expect(400);
  for (const key of ['userId', 'jobId']) {
    for (const value of ['', 'bad']) await request(app).get(path).query({ [key]: value }).expect(400);
  }
  await request(app).get('/api/jobs?postedBy=').expect(400);
  const userPath = '/api/users/' + candidate.id.toUpperCase() + '/applications';
  await request(app).get(userPath).query({ userId: poster.id, jobId: 'bad' }).expect(400);
  const same = await request(app).get(userPath).query({ ...filter, userId: candidate.id.toUpperCase() }).expect(200);
  assert.deepEqual(same.body.map((item) => item.id), [body.id]);
  await submitter.post(userPath).send(payload).expect(409);
  const jobs = await request(app).get('/api/users/' + poster.id.toUpperCase() + '/jobs').query({ postedBy: poster.id }).expect(200);
  assert.ok(jobs.body.some((item) => item.id === otherJob.id));
});
