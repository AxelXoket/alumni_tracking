const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const { asUser, member } = require('./helpers/member');
const testServer = require('./helpers/server');
const { userModel } = require('../src/models/user.model');
const app = testServer();
let alice, bob, admin;

async function account(role, name) {
  const user = await userModel.create({ name, email: name + '@example.org', role });
  return { ...user, http: await asUser(app, user.id) };
}

before(async () => {
  await prepareDatabase();
  alice = await account('student', 'Alice');
  bob = await account('faculty', 'Bob');
  admin = member(app);
});
after(closeDatabase);

it('keeps account links and administration actions private', async () => {
  for (const route of ['/dashboard', '/my-jobs', '/my-applications', '/admin', '/profile']) {
    await request(app).get(route).expect(302);
  }
  await request(app).get('/api/admin/overview').expect(401);
  await bob.http.get('/api/admin/overview').expect(403);
  await alice.http.get('/admin').expect(403);
  for (const route of ['/admin/users/' + bob.id + '/role', '/admin/users/' + bob.id + '/delete',
    '/admin/jobs/' + bob.id + '/status', '/admin/jobs/' + bob.id + '/delete']) {
    await alice.http.post(route).send({}).expect(403);
  }
  const guest = (await request(app).get('/')).text;
  assert.ok(guest.includes('href="/login"') && !guest.includes('href="/profile"'));
  for (const person of [alice, bob, await account('alumni', 'Eve')]) {
    const { text } = await person.http.get('/').expect(200);
    assert.ok(text.includes('href="/my-jobs"') && text.includes('href="/my-applications"'));
    assert.ok(!text.includes('href="/login"') && !text.includes('href="/admin"'));
    assert.equal(text.includes('href="/announcements?mine=1"'), person === bob);
  }
});

it('edits only personal fields and preserves escaped values', async () => {
  for (const body of [{ role: 'admin' }, { emailVerified: true }, { email: bob.email }, { id: bob.id }]) {
    await alice.http.post('/profile').send(body).expect(403);
  }
  await alice.http.post('/profile').send({ graduationYear: 2101 }).expect(400);
  await alice.http.post('/profile').type('form').send({ graduationYear: '2100', bio: 'My <story>', isAlumni: 'true' }).expect(303);
  const { text } = await alice.http.get('/profile').expect(200);
  assert.match(text, /My &lt;story&gt;/);
  assert.ok(!text.includes('name="role"'));
  assert.equal((await alice.http.get('/api/auth/me')).body.isAlumni, true);
  assert.ok(!(await bob.http.get('/profile')).text.includes('My &lt;story&gt;'));
});

it('shows the latest four notices and filters by publishing account', async () => {
  for (let index = 0; index < 5; index++) {
    await (index % 2 ? admin : bob.http).post('/api/announcements').send({
      title: 'Campus bulletin ' + index, author: 'Campus',
    }).expect(201);
  }
  const { text } = await bob.http.get('/announcements?mine=1').expect(200);
  assert.match(text, /Campus bulletin 4/);
  assert.doesNotMatch(text, /Campus bulletin 3/);
  const panel = await bob.http.get('/dashboard').expect(200);
  assert.equal(panel.text.match(/Campus bulletin/g).length, 4);
  assert.doesNotMatch(panel.text, /Campus bulletin 0/);
});

it('separates sent applications from received ones and retains closed listings', async () => {
  const body = { title: 'Private internship', company: 'Campus' };
  await alice.http.post('/my-jobs').send({ ...body, postedBy: bob.id }).expect(400);
  await alice.http.post('/my-jobs').send(body).expect(303);
  const [item] = (await alice.http.get('/api/users/' + alice.id + '/jobs')).body;
  await bob.http.post('/api/jobs/' + item.id + '/applications').send({ coverLetter: 'My private note' }).expect(201);
  await admin.post('/admin/jobs/' + item.id + '/status').send({ status: 'closed' }).expect(303);
  const listing = (await alice.http.get('/my-jobs').expect(200)).text;
  assert.match(listing, /Private internship/);
  assert.match(listing, />closed<\/span>/);
  assert.doesNotMatch((await bob.http.get('/my-jobs')).text, /Private internship/);
  assert.match((await bob.http.get('/my-applications')).text, /My private note/);
  assert.doesNotMatch((await alice.http.get('/my-applications')).text, /Private internship/);
  const panel = (await alice.http.get('/dashboard')).text;
  assert.ok(panel.includes('My jobs (1)') && panel.includes('My applications (0)'));
  assert.match((await bob.http.get('/dashboard')).text, /My applications \(1\)/);
  const before = (await admin.get('/api/admin/overview').expect(200)).body.counts;
  await admin.post('/admin/jobs/' + item.id + '/delete').send({}).expect(303);
  const after = (await admin.get('/api/admin/overview')).body.counts;
  assert.equal(after.jobs, before.jobs - 1);
  assert.equal(after.applications, before.applications - 1);
});

it('reflects role changes and deletions without exposing private account fields', async () => {
  const path = '/api/admin/users/' + alice.id + '/role';
  await bob.http.patch(path).send({ role: 'admin' }).expect(403);
  await alice.http.post('/profile').send({ isAlumni: false }).expect(303);
  const studentTotals = (await admin.get('/api/admin/overview')).body.counts;
  await alice.http.post('/profile').send({ isAlumni: true }).expect(303);
  const initial = (await admin.get('/api/admin/overview')).body.counts;
  assert.equal(initial.alumni, studentTotals.alumni + 1);
  await admin.patch(path).send({ role: 'admin' }).expect(200);
  const { body } = await admin.get('/api/admin/overview').expect(200);
  const person = body.users.find((user) => user.id === alice.id);
  assert.equal(person.role, 'admin');
  assert.deepEqual(Object.keys(person).sort(), ['emailVerified', 'id', 'isAlumni', 'name', 'role']);
  assert.equal(body.counts.administrators, initial.administrators + 1);
  assert.equal(body.counts.alumni, initial.alumni);
  const { text } = await admin.get('/admin').expect(200);
  for (const [key, count] of Object.entries(body.counts)) {
    assert.ok(text.includes('>' + count + '</strong><span class="stat__label">' + key));
  }
  await admin.post('/admin/users/' + alice.id + '/role').send({ role: 'student' }).expect(303);
  await admin.post('/admin/users/' + alice.id + '/delete').send({}).expect(303);
  assert.equal((await admin.get('/api/admin/overview')).body.counts.members, initial.members - 1);
});

it('shows work and graduation separately from access roles without sharing a private bio', async () => {
  const person = await account('student', 'Dana');
  const path = '/users/' + person.id;
  const original = await bob.http.get(path).expect(200);
  assert.ok(original.text.includes('<dt>Graduate</dt><dd>No</dd>'));
  await person.http.post('/profile').send({
    isAlumni: true, company: 'Lab & Co', jobTitle: 'Developer <I>', bio: 'Private background',
  }).expect(303);
  const { text } = await bob.http.get(path).expect(200);
  assert.ok(text.includes('>student</span>'));
  assert.ok(text.includes('<dt>Graduate</dt><dd>Yes</dd>'));
  assert.ok(text.includes('<dt>Company</dt><dd>Lab &amp; Co</dd>'));
  assert.ok(text.includes('<dt>Job title</dt><dd>Developer &lt;I&gt;</dd>'));
  assert.ok(!text.includes(person.email) && !text.includes('Private background'));
  await person.http.get(path).expect(200).expect(/Private background/);
  await bob.http.get('/users').expect(200).expect(/Alumni role/);
});
