const nodemailer = require('nodemailer');
const { session } = require('../config');
const { validate, EMAIL_PATTERN } = require('../lib/validate');
const { issueLink } = require('./auth.service');
const HttpError = require('../lib/http-error');

const actions = {
  activate: ['activate', 'Activate your account'],
  reset: ['reset-password', 'Reset your password'],
  verify: ['verify-email', 'Verify your email'],
};

function singleAddress(address) {
  return typeof address === 'string' && EMAIL_PATTERN.test(address) && !/[,;<>:"\\()]/.test(address);
}

function createMailer(env = {}, { request = fetch, transport = nodemailer.createTransport } = {}) {
  const inbox = [];
  const history = [];
  const from = env.MAIL_FROM;
  const mode = env.MAIL_MODE || 'capture';
  let provider = 'disabled';
  let smtp;
  if (mode === 'capture' && env.NODE_ENV !== 'production') provider = mode;
  if (singleAddress(from) && mode === 'api' && env.MAILTRAP_TOKEN) provider = mode;
  if (singleAddress(from) && mode === 'smtp' && env.MAILTRAP_USER && env.MAILTRAP_PASSWORD) {
    provider = mode;
    smtp = transport({
      host: 'live.smtp.mailtrap.io', port: 587, requireTLS: true,
      auth: { user: env.MAILTRAP_USER, pass: env.MAILTRAP_PASSWORD },
      connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
      disableFileAccess: true, disableUrlAccess: true,
    });
  }

  function record(kind, status) {
    history.unshift({ time: new Date().toISOString(), kind, provider, status });
    if (history.length > 5) history.pop();
    return status;
  }

  async function send(kind, message) {
    if (provider === 'disabled') return record(kind, 'unavailable');
    if (!singleAddress(message.to)) return record(kind, 'failed');
    try {
      if (provider === 'capture') {
        inbox.unshift(message);
        if (inbox.length > 20) inbox.pop();
        return record(kind, 'captured');
      }
      if (smtp) {
        const result = await smtp.sendMail({ from, ...message });
        return record(kind, result.accepted?.length === 1 ? 'accepted' : 'failed');
      }
      const { to, ...content } = message;
      const response = await request('https://send.api.mailtrap.io/api/send', {
        method: 'POST', signal: AbortSignal.timeout(8000), redirect: 'error',
        headers: { Authorization: 'Bearer ' + env.MAILTRAP_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: { email: from }, to: [{ email: to }], ...content }),
      });
      return record(kind, response.ok && (await response.json()).success === true ? 'accepted' : 'failed');
    } catch {
      return record(kind, 'failed');
    }
  }

  async function accountLink(user, kind) {
    try {
      const token = await issueLink(user.id, kind, user.email);
      const [path, subject] = actions[kind];
      const url = new URL('/' + path, session.origin);
      url.searchParams.set('token', token);
      return await send(kind, {
        to: user.email, subject,
        text: subject + '\n' + url.href + '\nThis link expires in one hour.',
        html: '<p><a href="' + url.href + '">' + subject + '</a></p><p>This link expires in one hour.</p>',
      });
    } catch {
      return record(kind, 'failed');
    }
  }

  function test(body) {
    const { to, subject, message } = validate(body, {
      to: { required: true, max: 255 }, subject: { required: true, max: 160 }, message: { required: true, max: 4000 },
    });
    if (!singleAddress(to) || /[\r\n]/.test(subject)) throw HttpError.badRequest('Check the address and subject');
    return send('test', { to, subject, text: message });
  }

  return { accountLink, test, inbox, summary: () => ({ provider, history: history.slice() }) };
}

module.exports = { createMailer };
