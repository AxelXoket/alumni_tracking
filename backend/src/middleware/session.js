const crypto = require('node:crypto');
const { session } = require('../config');
const { current } = require('../services/auth.service');
const HttpError = require('../lib/http-error');

const cookieName = 'alumni_session';
const cookieOptions = { httpOnly: true, secure: session.secure, sameSite: 'lax', path: '/' };
const cookie = { ...cookieOptions, maxAge: session.duration * 1000 };

function csrfToken(token) {
  return crypto.createHmac('sha256', session.secret).update('form:' + token).digest('hex');
}

function sameToken(left, right) {
  return typeof left === 'string' && /^[a-f0-9]{64}$/.test(left) &&
    crypto.timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

async function identify(req, res, next) {
  const auth = req.get('Authorization');
  const bearer = auth?.match(/^Bearer ([^\s]+)$/i)?.[1];
  const stored = req.cookies[cookieName];
  if (auth !== undefined && (!bearer || (stored && stored !== bearer))) {
    throw new HttpError(401, 'Provide one valid session');
  }
  const token = bearer || stored;
  req.account = token ? await current(token) : null;
  if (token && !req.account) {
    if (stored) res.clearCookie(cookieName, cookieOptions);
    if (auth || req.path.startsWith('/api/') || req.method !== 'GET') throw new HttpError(401, 'Sign in again');
  }
  res.locals.account = req.account;
  if (req.account) res.set('Cache-Control', 'private, no-store');
  const signIn = ['/login', '/register', '/activate', '/forgot-password', '/reset-password'].includes(req.path.toLowerCase().replace(/\/+$/, ''));
  let nonce = req.account && stored ? stored : req.cookies.alumni_form;
  if (signIn && !req.account && req.method === 'GET') {
    if (!nonce) nonce = crypto.randomBytes(32).toString('hex');
    res.cookie('alumni_form', nonce, cookie);
  }
  res.locals.csrf = nonce ? csrfToken(nonce) : '';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (stored || signIn)) {
    const supplied = req.get('X-CSRF-Token') || req.body?._csrf;
    const origin = req.get('Origin');
    const local = !session.secure && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) &&
      origin === 'http://' + req.get('Host');
    if (!nonce || !sameToken(supplied, res.locals.csrf) || (origin && origin !== session.origin && !local)) {
      throw new HttpError(403, 'Refresh the page and submit the form again');
    }
  }
  next();
}

function signedIn(req, res, next) {
  if (req.account) return next();
  if (req.path.startsWith('/api/') || req.originalUrl.startsWith('/api/')) throw new HttpError(401, 'Sign in first');
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl.split('?')[0]));
}

function admin(req, res, next) {
  if (!req.account) return signedIn(req, res, next);
  if (req.account.role !== 'admin') throw new HttpError(403, 'Administrator access required');
  next();
}

module.exports = { identify, admin, signedIn, cookieName, cookieOptions, cookie };
