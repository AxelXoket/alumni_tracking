const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const { asUser, member } = require('./helpers/member');
const testServer = require('./helpers/server');
const { userModel } = require('../src/models/user.model');
const { applicationModel } = require('../src/models/application.model');
const { changeRole } = require('../src/services/user.service');
const { getPool } = require('../src/db/pool');

const app = testServer();
let student, graduate, teacher, peer, admin;
async function account(role, name) {
  const item = await userModel.create({ name: 'Same Name', email: name + '@example.org', role });
  return { ...item, http: await asUser(app, item.id) };
}
before(async () => {
  await prepareDatabase();
  student = await account('student', 'student');
  graduate = await account('alumni', 'graduate');
  teacher = await account('faculty', 'teacher');
  peer = await account('faculty', 'peer');
  admin = { ...(await member(app).get('/api/auth/me')).body, http: member(app) };
});
after(closeDatabase);
const posting = { title: 'Analyst', company: 'Lab' };
const createJob = async (person, extra) => (await person.http.post('/api/jobs').send({ ...posting, ...extra }).expect(201)).body;

it('requires a session on private web and API paths', async () => {
  for (const path of ['/applications', '/users', '/jobs/new', '/announcements/new']) {
    await request(app).get(path).expect(302).expect('Location', /^\/login/);
  }
  for (const path of ['/users', '/jobs', '/announcements', '/applications']) {
    await request(app).post('/api' + path).send({}).expect(401);
  }
  await request(app).get('/api/users').expect(401);
  await request(app).get('/api/applications').expect(401);
  const { body } = await student.http.get('/api/users/' + graduate.id).expect(200);
  assert.equal(body.email, undefined);
  assert.equal(body.emailVerified, undefined);
  const directory = await student.http.get('/users').expect(200);
  assert.ok(!directory.text.includes(graduate.email));
  assert.ok(!directory.text.includes('/users/new'));
  await student.http.post('/users/new').type('form').send({ role: 'admin' }).expect(403);
  await admin.http.post('/users/' + graduate.id + '/edit').type('form').send({ role: 'admin' }).expect(403);
});

it('checks job publishing and editing for each membership', async () => {
  for (const person of [student, graduate, teacher]) {
    const job = await createJob(person, { status: 'draft' });
    const path = '/jobs/' + job.id;
    assert.equal(job.userId, person.id);
    await person.http.get('/jobs').expect(200).expect(/href="\/jobs\/new"/);
    await person.http.get(path + '/edit').expect(200);
    await peer.http.get(path + '/edit').expect(403);
    await peer.http.post(path + '/edit').type('form').send({ title: 'Other' }).expect(403);
    await peer.http.patch('/api' + path).send({ title: 'Other' }).expect(404);
    await request(app).get(path).expect(404);
    assert.ok(!(await peer.http.get('/api/jobs?status=draft')).body.some((item) => item.id === job.id));
    await person.http.patch('/api' + path).send({ status: 'active' }).expect(200);
    await peer.http.delete('/api' + path).expect(403);
    await peer.http.post('/api/users/' + person.id + '/jobs').send(posting).expect(403);
    assert.equal((await person.http.get('/api' + path)).body.title, job.title);
    await person.http.delete('/api' + path).expect(200);
  }
});

it('keeps equal signatures and unlinked announcements separate', async () => {
  for (const person of [student, graduate]) {
    await person.http.post('/api/announcements').send({ title: 'Hello' }).expect(403);
    await person.http.get('/announcements/new').expect(403);
    await person.http.get('/announcements').expect(200).expect((res) => assert.ok(!res.text.includes('/announcements/new')));
  }
  const data = { title: 'New notice', author: teacher.name };
  const { body } = await teacher.http.post('/api/announcements').send(data).expect(201);
  const path = '/announcements/' + body.id;
  assert.equal(body.publisherId, teacher.id);
  await peer.http.post('/announcements/new').type('form').send(data).expect(303);
  await peer.http.post(path + '/edit').type('form').send(data).expect(403);
  await peer.http.delete('/api' + path).expect(403);
  assert.ok(!(await peer.http.get(path)).text.includes(path + '/edit'));
  assert.ok((await teacher.http.get(path)).text.includes(path + '/edit'));
  await teacher.http.patch('/api' + path).send({ author: 'Office' }).expect(200);
  const legacy = (await admin.http.get('/api/announcements')).body.find((item) => !item.publisherId);
  await teacher.http.delete('/api/announcements/' + legacy.id).expect(403);
  await admin.http.patch('/api/announcements/' + legacy.id).send({ priority: 'low' }).expect(200);
  await teacher.http.delete('/api' + path).expect(200);
});

it('separates a candidate from the reviewer and preserves withdrawn applications', async () => {
  const job = await createJob(teacher);
  const submit = '/api/jobs/' + job.id + '/applications';
  const other = await createJob(graduate);
  for (const action of ['apply', 'applications']) {
    await student.http.post('/jobs/' + job.id + '/' + action).type('form').send({ jobId: other.id }).expect(400);
    assert.equal(await applicationModel.findByPair(student.id, job.id), null);
    assert.equal(await applicationModel.findByPair(student.id, other.id), null);
  }
  await graduate.http.post(submit).send({ userId: student.id }).expect(403);
  const item = (await student.http.post(submit).send({ coverNote: 'Private letter' }).expect(201)).body;
  const path = '/applications/' + item.id;
  assert.equal(item.userId, student.id);
  assert.equal(item.status, 'applied');
  for (const reader of [graduate, peer]) {
    await reader.http.get(path).expect(403);
    await reader.http.get(submit + '/' + item.id).expect(403);
    await reader.http.get(submit).expect(403);
    assert.ok(!(await reader.http.get('/api/applications')).body.some((row) => row.id === item.id));
    assert.ok(!(await reader.http.get('/jobs/' + job.id)).text.includes('Private letter'));
  }
  assert.ok(!(await request(app).get('/jobs/' + job.id)).text.includes('Private letter'));
  await student.http.patch('/api' + path).send({ status: 'accepted' }).expect(403);
  await teacher.http.patch('/api' + path).send({ coverLetter: 'Other' }).expect(403);
  await teacher.http.patch('/api' + path).send({ status: 'reviewing' }).expect(200);
  await student.http.post(path + '/status').type('form').send({ status: 'withdrawn' }).expect(303);
  await student.http.delete('/api' + path).expect(403);
  await teacher.http.patch('/api' + path).send({ status: 'accepted' }).expect(409);
  assert.equal((await applicationModel.findById(item.id)).status, 'withdrawn');
  const own = (await admin.http.post(submit).send({}).expect(201)).body;
  await admin.http.patch('/api/applications/' + own.id).send({ status: 'accepted' }).expect(403);
  await admin.http.delete('/api/applications/' + own.id).expect(200);
});

it('enforces the posting state and inclusive application deadline', async () => {
  const { rows: [days] } = await getPool().query(`SELECT day::text AS today, (day - 1)::text AS yesterday
    FROM (SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date AS day) d`);
  for (const extra of [{ status: 'draft' }, { status: 'closed' }, { applicationDeadline: days.yesterday }]) {
    const job = await createJob(graduate, extra);
    await student.http.post('/api/applications').send({ jobId: job.id }).expect(409);
    assert.equal(await applicationModel.findByPair(student.id, job.id), null);
  }
  const job = await createJob(graduate, { applicationDeadline: days.today });
  await student.http.post('/api/applications').send({ jobId: job.id }).expect(201);
  await graduate.http.post('/api/applications').send({ jobId: job.id }).expect(409);
});

it('serializes demotions and keeps an active administrator', async () => {
  await admin.http.delete('/api/users/' + admin.id).expect(409);
  await assert.rejects(changeRole(admin.id, { role: 'student' }, admin), { status: 409 });
  const other = await account('admin', 'second-admin');
  await admin.http.delete('/api/users/' + admin.id).expect(409);
  const changes = await Promise.allSettled([admin, other].map((actor) => changeRole(actor.id, { role: 'alumni' }, actor)));
  assert.deepEqual(changes.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await userModel.findAll({ role: 'admin' })).length, 1);
});
