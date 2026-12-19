const { it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { join } = require('node:path');
const { prepareDatabase, closeDatabase } = require('./helpers/database');
const testServer = require('./helpers/server');
const { userModel } = require('../src/models/user.model');
const { jobPostingModel } = require('../src/models/job-posting.model');
const { announcementModel } = require('../src/models/announcement.model');
const { applicationModel } = require('../src/models/application.model');

const mail = require('../src/services/mail.service').createMailer();
const avatar = 'https://res.cloudinary.com/campus/image/upload/v1/picture.png';
const media = require('../src/services/media.service').createMedia({
  CLOUDINARY_CLOUD_NAME: 'campus', CLOUDINARY_API_KEY: 'test', CLOUDINARY_API_SECRET: 'test',
  AVATAR_SOURCE_HOSTS: 'images.example.org',
}, { request: async () => ({ ok: true, json: async () => ({ resource_type: 'image', secure_url: avatar }) }) });
const app = testServer({ mail, media });
let browser, origin, entries;
const output = process.env.SCREENSHOT_DIR;
before(async () => {
  await prepareDatabase();
  origin = 'http://127.0.0.1:' + app.address().port;
  const groups = { users: userModel, announcements: announcementModel, jobs: jobPostingModel, applications: applicationModel };
  entries = ['/', '/about', '/dashboard', '/profile', '/my-jobs', '/my-applications', '/admin'];
  for (const [area, model] of Object.entries(groups)) {
    const [item] = await model.findAll();
    const base = '/' + area;
    entries.push(base, base + '/new', base + '/' + item.id);
    if (area !== 'applications') entries.push(base + '/' + item.id + '/edit');
  }
  console.log('Browser entry points', entries);
  browser = await chromium.launch({
    channel: 'chrome', headless: true, args: [
      '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-quic',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--proxy-server=http://127.0.0.1:1',
    ],
  });
});
after(async () => {
  await browser?.close();
  await closeDatabase();
});

async function openPage(width, javaScriptEnabled = true, token = require('./helpers/member').getAdminToken()) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, javaScriptEnabled, serviceWorkers: 'block' });
  if (token) await page.context().addCookies([{ name: 'alumni_session', value: token, url: origin }]);
  page.setDefaultTimeout(5000);
  await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ?
    route.continue() : route.abort());
  return page;
}

for (const width of [360, 768, 1440]) {
  it('fits all pages and restores keyboard focus at ' + width, async () => {
    await prepareDatabase();
    const page = await openPage(width);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const [index, path] of entries.entries()) {
      const response = await page.goto(origin + path);
      assert.equal(response.status(), 200, path);
      if (path === '/announcements') {
        const offsets = await page.locator('.notice__foot').evaluateAll((rows) =>
          rows.map((row) => row.querySelector('button').getBoundingClientRect().left - row.getBoundingClientRect().left));
        assert.ok(offsets.length >= 3);
        assert.ok(offsets.every((offset) => Math.abs(offset) < 1), 'Notice action positions ' + offsets);
      }
      if (output) await page.screenshot({ path: join(output, width + '-' + index + '.png'), fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(overflow, 0, path + ' overflows by ' + overflow);
      assert.ok(await page.locator('h1').first().isVisible(), path);
    }
    await page.goto(origin + '/jobs');
    const trigger = page.locator('[href="/jobs/new"]');
    await trigger.focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('dialog[open]').isVisible());
    assert.ok(await page.locator('dialog :focus').count());
    await page.keyboard.press('Escape');
    assert.ok(await trigger.evaluate((node) => document.activeElement === node));
    assert.deepEqual(errors, []);
    const [person] = await userModel.findAll();
    const job = await jobPostingModel.create({ title: 'Research ' + width, company: 'College', userId: person.id });
    const fallback = await openPage(width, false);
    await fallback.goto(origin + '/jobs/' + job.id);
    const candidate = await fallback.inputValue('aside [name=userId]');
    await fallback.fill('[name=coverLetter]', 'A new letter');
    await fallback.fill('[name=resumeUrl]', 'http://example.org/cv');
    const [rejected] = await Promise.all([
      fallback.waitForResponse((r) => r.request().method() === 'POST'),
      fallback.click('aside button[type=submit]'),
    ]);
    assert.equal(rejected.status(), 400, 'Form origin ' + rejected.request().headers().origin);
    await fallback.waitForSelector('aside [role=alert]');
    assert.equal(await fallback.inputValue('aside [name=userId]'), candidate);
    assert.equal(await fallback.inputValue('[name=coverLetter]'), 'A new letter');
    assert.equal(await fallback.inputValue('[name=resumeUrl]'), 'http://example.org/cv');
    await fallback.fill('[name=resumeUrl]', 'https://example.org/cv');
    await fallback.click('aside button[type=submit]');
    await fallback.waitForURL('**/jobs/' + job.id + '?status=applied');
    assert.equal((await applicationModel.findByPair(candidate, job.id)).coverLetter, 'A new letter');
    await fallback.goto(origin + '/applications/' + (await applicationModel.findByPair(candidate, job.id)).id + '/edit');
    assert.equal(await fallback.inputValue('[name=coverLetter]'), 'A new letter');
    if (output) await fallback.screenshot({ path: join(output, width + '-17.png'), fullPage: true });
    await fallback.close();
    await page.close();
  });
}

it('reaches forms and retains rejected input without JavaScript', async () => {
  const page = await openPage(360, false);
  for (const area of ['users', 'announcements', 'jobs', 'applications']) {
    await page.goto(origin + '/' + area);
    await page.locator('[href="/' + area + '/new"]').click();
    await page.waitForURL('**/' + area + '/new');
    assert.ok(await page.locator('main form button[type=submit]').isVisible());
  }
  await page.goto(origin + '/announcements/new');
  await page.fill('[name=title]', 'A');
  await page.fill('[name=content]', 'Keep this <text>');
  const [invalid] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST'), page.click('main button[type=submit]'),
  ]);
  assert.equal(invalid.status(), 400, 'Editor origin ' + invalid.request().headers().origin);
  await page.waitForSelector('[role=alert]');
  assert.equal(await page.inputValue('[name=content]'), 'Keep this <text>');
  await page.fill('[name=title]', 'Upcoming visit');
  await page.click('main button[type=submit]');
  await page.waitForURL('**/announcements?status=created');
  await page.getByText('Upcoming visit', { exact: true }).first().click();
  await page.locator('a[href$="/edit"]').click();
  assert.equal(await page.inputValue('[name=title]'), 'Upcoming visit');
  await page.close();
});

it('submits the same job dialog across membership roles', async () => {
  for (const role of ['student', 'alumni', 'faculty']) {
    const user = await userModel.create({ name: 'Member', email: role + '@example.org', role });
    const token = await require('./helpers/member').tokenFor(user.id);
    const page = await openPage(360, true, token);
    await page.goto(origin + '/jobs');
    assert.ok(await page.locator('nav a[href="/my-jobs"]').isVisible());
    await page.locator('a[href="/jobs/new"]').click();
    const form = page.locator('#job-form-dialog');
    await form.locator('[name=userId]').selectOption(user.id);
    await form.locator('[name=title]').fill(role + ' job');
    await form.locator('[name=company]').fill('New employer');
    await form.locator('button[type=submit]').click();
    await page.waitForSelector('[data-flash]');
    const [posted] = await jobPostingModel.findAll({ userId: user.id });
    assert.equal(posted.title, role + ' job');
    await page.goto(origin + '/announcements');
    assert.equal(await page.locator('a[href="/announcements/new"]').count(), role === 'faculty' ? 1 : 0);
    if (role === 'faculty') {
      await page.locator('a[href="/announcements/new"]').click();
      await page.fill('dialog[open] [name=title]', 'Public lecture');
      await page.click('dialog[open] button[type=submit]');
      await page.getByText('Public lecture', { exact: true }).first().waitFor();
      assert.equal((await announcementModel.findAll({ search: 'Public lecture' }))[0].publisherId, user.id);
    }
    await page.close();
  }
});

it('signs up, verifies an address and recovers access without JavaScript', async () => {
  const page = await openPage(360, false, null);
  const email = 'recovery@example.org';
  const password = require('node:crypto').randomBytes(18).toString('hex');
  const visit = async () => {
    const url = new URL(mail.inbox[0].text.split('\n')[1]);
    await page.goto(origin + url.pathname + url.search);
  };
  const submitPassword = async (value) => {
    await page.fill('[name=password]', value);
    await page.fill('[name=confirmPassword]', value);
    await page.click('main button[type=submit]');
  };
  await page.goto(origin + '/register');
  await page.fill('[name=name]', 'Browser Member');
  await page.fill('[name=email]', email);
  await submitPassword(password);
  await page.waitForURL('**/dashboard');
  assert.match(await page.innerText('main'), /captured/);
  assert.equal(await page.innerText('.page-head h1 + p'), 'Email verification pending');
  await visit();
  assert.match(await page.innerText('main'), /Email verified/);
  await page.goto(origin + '/dashboard');
  assert.equal(await page.innerText('.page-head h1 + p'), 'Email verified');
  await page.goto(origin + '/logout');
  await page.click('main button[type=submit]');
  await page.goto(origin + '/login');
  await page.click('a[href="/forgot-password"]');
  await page.fill('[name=email]', email);
  await page.click('main button[type=submit]');
  assert.match(await page.innerText('main'), /check your inbox/);
  await visit();
  await submitPassword(password + 'new');
  await page.waitForURL('**/login');
  await page.fill('[name=email]', email);
  await page.fill('[name=password]', password + 'new');
  await page.click('main button[type=submit]');
  await page.waitForURL('**/dashboard');
  assert.ok(await page.locator('nav a[href="/my-jobs"]').isVisible());
  await page.close();
});

it('renders an approved avatar and blocks other image origins in the browser', async () => {
  const page = await openPage(768);
  await page.route(avatar, (route) => route.fulfill({
    status: 200, contentType: 'image/svg+xml', path: join(__dirname, '../public/campus.svg'),
  }));
  await page.goto(origin + '/profile');
  await page.fill('input[name=avatarUrl]', 'https://images.example.org/portrait.png');
  await page.click('main form button');
  await page.waitForURL('**/profile?status=updated');
  assert.ok(await page.locator('main img.avatar').evaluate((image) => image.complete && image.naturalWidth > 0));
  const result = await page.evaluate(async () => {
    const image = new Image();
    const blocked = new Promise((resolve) => document.addEventListener('securitypolicyviolation',
      (event) => resolve(event.violatedDirective), { once: true }));
    image.src = 'https://images.example.org/other.png';
    return Promise.race([blocked, new Promise((resolve) => setTimeout(() => resolve('timeout'), 1500))]);
  });
  assert.equal(result, 'img-src');
  await page.close();
});

it('uses Calibri first for navigation, content, totals and form controls', async () => {
  const page = await openPage(768);
  try {
    for (const [path, selectors] of [
      ['/', ['body', '.brand__name', 'nav a', 'h1', '.tally strong', '.directory strong', 'td:first-child', 'code']],
      ['/announcements', ['.stat__value', '.empty']],
      ['/404', ['.empty-state__code']],
      ['/jobs/new', ['label', 'input[name=title]', 'select', 'textarea', 'main button[type=submit]']],
    ]) {
      await page.goto(origin + path);
      for (const selector of selectors) {
        const families = await page.locator(selector).evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node).fontFamily.split(',')[0].trim()));
        assert.ok(families.length, path + ' missing ' + selector);
        for (const family of families) assert.equal(family, 'Calibri', path + ' ' + selector);
      }
    }
  } finally {
    await page.close();
  }
});
