const { asUser } = require('./helpers/member');
const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { member: request } = require('./helpers/member');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const testServer = require('./helpers/server');
const { userModel } = require('../src/models/user.model');
const { jobPostingModel } = require('../src/models/job-posting.model');
const { applicationModel } = require('../src/models/application.model');

const app = testServer();
let poster, candidate;
before(async () => {
  await prepareDatabase();
  [poster, candidate] = await userModel.findAll();
});
after(closeDatabase);

it('counts only active jobs on both home addresses', async () => {
  const count = async (path) => {
    const { text } = await request(app).get(path).expect(200);
    assert.equal((text.match(/<strong>\d+<\/strong><span>/g) || []).length, 4);
    return Number(text.match(/<strong>(\d+)<\/strong><span>Open jobs/)[1]);
  };
  const initial = await count('/');
  const data = { title: 'Counsellor', company: 'College', userId: poster.id };
  await jobPostingModel.create({ ...data, status: 'closed' });
  assert.equal(await count('/home'), initial);
  await jobPostingModel.create(data);
  assert.equal(await count('/'), initial + 1);
});

it('keeps entered values and escapes invalid form submissions', async () => {
  for (const area of ['users', 'jobs', 'announcements', 'applications']) {
    const { text } = await request(app).get('/' + area).expect(200);
    assert.ok(text.includes('href="/' + area + '/new"'));
    await request(app).get('/' + area + '/new').expect(200).expect(/<form method="post"/);
  }
  const { text } = await request(app).post('/announcements/new').type('form')
    .send({ title: '!', content: '<script>never()</script>' }).expect(400);
  assert.match(text, /&lt;script&gt;never\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(text, /<script>never/);
});

it('connects publisher, posting, candidate and application details', async () => {
  const submitter = await asUser(app, candidate.id);
  const list = '/users/' + poster.id + '/jobs';
  await request(app).post(list).type('form').send({ title: 'Associate', company: 'Lab' }).expect(303);
  const [job] = await jobPostingModel.findAll({ userId: poster.id, search: 'Associate' });
  await request(app).get(list).expect(200).expect(/Associate/);
  const path = '/jobs/' + job.id;
  await request(app).get(path + '/edit').expect(200).expect(/Associate/);
  await request(app).post(path + '/edit').type('form').send({ title: 'Researcher' }).expect(303);
  for (const suffix of ['/apply', '/applications']) {
    const invalid = await submitter.post(path + suffix).type('form')
      .send({ userId: candidate.id, coverLetter: 'Retain me', resumeUrl: 'http://example.org/file' }).expect(400);
    assert.match(invalid.text, />Retain me<\/textarea>/);
    assert.ok(invalid.text.includes('value="' + candidate.id + '"'));
    assert.match(invalid.text, /value="http:\/\/example.org\/file"/);
  }
  await submitter.post(path + '/applications').type('form').send({ userId: candidate.id }).expect(303);
  const item = await applicationModel.findByPair(candidate.id, job.id);
  const detail = '/applications/' + item.id;
  for (const page of [path + '/applications', '/users/' + candidate.id + '/applications', '/users/' + candidate.id]) {
    const { text } = await request(app).get(page).expect(200);
    assert.ok(text.includes(detail), page);
  }
  await submitter.post(detail + '/edit').type('form').send({ coverNote: 'My new letter' }).expect(303);
  await request(app).get(detail).expect(200).expect(/My new letter/).expect(/Researcher/);
  await submitter.post(detail + '/status').type('form').send({ status: 'withdrawn' }).expect(303);
  assert.equal((await applicationModel.findById(item.id)).status, 'withdrawn');
});

it('filters all boards without client scripts', async () => {
  for (const area of ['users', 'jobs', 'announcements', 'applications']) {
    const { text } = await request(app).get('/' + area).query({ search: 'nothing-match-987654' }).expect(200);
    assert.match(text, /<form method="get"/);
    assert.match(text, /data-empty-for="[^"]+"\s*>No .* match/);
  }
});
