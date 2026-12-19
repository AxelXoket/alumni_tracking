const { asUser } = require('./helpers/member');
const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { member: request } = require('./helpers/member');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const testServer = require('./helpers/server');
const notices = require('../src/services/announcement.service');
const { userModel } = require('../src/models/user.model');

const app = testServer();
let poster;
let candidate;
before(async () => {
  await prepareDatabase();
  [poster, candidate] = await Promise.all(['first', 'second'].map((key) =>
    userModel.create({ name: 'Faculty Member', role: 'faculty', email: key + '@example.org' })));
});
after(closeDatabase);

function postJob(body) {
  return request(app).post('/api/jobs').send({ userId: poster.id, title: 'A', company: 'B', ...body });
}

it('enforces trimmed title and company boundaries', async () => {
  for (const [field, values] of Object.entries({
    title: [undefined, '', '  ', 'x'.repeat(121)], company: [undefined, ' ', 'x'.repeat(151)],
  })) {
    for (const value of values) {
      const { body } = await postJob({ [field]: value }).expect(400);
      assert.equal(body.details[0].field, field);
      assert.ok(body.details[0].message.includes(field));
    }
  }
  for (const size of [1, 119, 120]) {
    const title = 'x'.repeat(size);
    const { body } = await postJob({ title: ' ' + title + ' ' }).expect(201);
    assert.equal(body.title, title);
    assert.equal(body.city, null);
    assert.equal(body.description, null);
    assert.equal(body.status, 'active');
  }
});

it('combines job filters and keeps city separate from location', async () => {
  const data = {
    title: 'Research', company: 'Lab', city: 'Bursa', location: 'Main campus',
    jobType: 'Part-Time', workMode: 'remote', requirements: 'Statistics', salary: 'Hourly',
    applicationDeadline: '2028-02-29', contactEmail: 'lab@example.org', status: 'closed',
  };
  const { body: job } = await postJob(data).expect(201);
  assert.equal(job.employmentType, 'part_time');
  for (const [key, value] of Object.entries(data)) if (key !== 'jobType') assert.equal(job[key], value);
  const filters = { userId: poster.id, status: 'closed', company: 'lab', city: 'bursa',
    jobType: 'part-time', workMode: 'remote', search: 'Research' };
  const list = (query) => request(app).get('/api/jobs').query(query).expect(200);
  assert.deepEqual((await list(filters)).body, [job]);
  for (const [key, value] of Object.entries({ userId: candidate.id, status: 'active', company: 'Other',
    city: 'Main campus', jobType: 'contract', workMode: 'hybrid', search: 'absent' })) {
    assert.deepEqual((await list({ ...filters, [key]: value })).body, []);
  }
  await postJob({ company: 'B'.repeat(150), city: 'C'.repeat(100), location: 'A'.repeat(150) }).expect(201);
  const { body } = await postJob({ location: 'Campus', jobType: 'remote' }).expect(201);
  for (const width of [100, 101, 120]) {
    const location = 'Z'.repeat(width);
    const created = await postJob({ location }).expect(201);
    const detail = await request(app).get('/api/jobs/' + created.body.id).expect(200);
    assert.equal(detail.body.city, location);
    assert.equal(detail.body.location, location);
  }
  assert.equal(body.workMode, 'remote');
  assert.equal(body.city, 'Campus');
  assert.deepEqual((await list({ city: 'Campus', userId: poster.id })).body, [body]);
  for (const invalid of [{ jobType: 'remote', workMode: 'hybrid' }, { jobType: 'contract', employmentType: 'internship' },
    { applicationDeadline: '2027-02-29' }, { city: 'x'.repeat(101) }, { location: 'x'.repeat(151) },
    { status: 'preview' }, { contactEmail: 'oops' }]) await postJob(invalid).expect(400);
});

it('keeps signatures independent from the publishing account', async () => {
  const data = { title: 'Hi', date: '2028-02-29' };
  const item = await notices.createAnnouncement(data, poster.id);
  assert.equal(item.publisherId, poster.id);
  assert.equal(item.date, data.date);
  assert.equal(item.category, 'general');
  assert.equal(item.content, '');
  await notices.updateAnnouncement(item.id, { author: candidate.name });
  assert.equal((await notices.getAnnouncement(item.id)).publisherId, poster.id);
  for (const invalid of [{ date: '2027-02-29' }, { publicationDate: '2028-03-01' },
    { publisherId: candidate.id }, { publisher_id: candidate.id }]) {
    await request(app).post('/api/announcements').send({ ...data, ...invalid }).expect(400);
  }
  const old = await notices.createAnnouncement({ title: 'Legacy', author: candidate.name });
  assert.equal(old.publisherId, null);
  assert.equal(old.date, new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date(old.createdAt)));
  const other = await notices.createAnnouncement(data, candidate.id);
  await userModel.delete(candidate.id);
  assert.equal((await notices.getAnnouncement(other.id)).publisherId, null);
  assert.equal((await notices.getAnnouncement(item.id)).publisherId, poster.id);
});

it('accepts one concurrent application and rejects candidate decisions', async () => {
  const { body: job } = await postJob({}).expect(201);
  const user = await userModel.create({ name: 'Applicant', email: 'apply@example.org' });
  const data = { userId: user.id, jobPostingId: job.id, status: 'Pending',
    resumeUrl: 'https://example.org/cv', coverNote: 'Hello' };
  const submitter = await asUser(app, user.id);
  const submit = (changes) => submitter.post('/api/applications').send({ ...data, ...changes });
  for (const invalid of [{ status: 'accepted' }, { status: 'rejected' }, { coverLetter: 'Other' },
    { resumeUrl: 'javascript:void(0)' }, { resumeUrl: 'https://pass@example.org' }]) await submit(invalid).expect(400);
  const pair = await Promise.all([submit(), submit()]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [201, 409]);
  const item = pair.find((r) => r.status === 201).body;
  assert.equal(item.status, 'applied');
  assert.equal(item.coverLetter, data.coverNote);
  assert.equal(item.resumeUrl, data.resumeUrl);
  assert.equal(item.appliedAt, item.createdAt);
  for (const [status, expected] of [['Reviewed', 'reviewing'], ['withdrawn', 'withdrawn']]) {
    const res = await (status === 'withdrawn' ? submitter : request(app)).patch('/api/applications/' + item.id).send({ status }).expect(200);
    assert.equal(res.body.status, expected);
  }
});
