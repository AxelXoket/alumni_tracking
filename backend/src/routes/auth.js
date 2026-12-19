const { Router } = require('express');
const auth = require('../services/auth.service');
const { signedIn, cookieName, cookie, cookieOptions } = require('../middleware/session');
const { fields } = require('../controllers/web/editor');
const HttpError = require('../lib/http-error');
const { errorText } = require('../lib/web');

const router = Router();
const titles = { login: 'Log in', register: 'Create account', logout: 'Log out', activate: 'Activate account',
  'forgot-password': 'Request a password link', 'reset-password': 'Reset password' };

function returnTo(value, role) {
  return typeof value === 'string' && /^\/(?!\/)[a-zA-Z0-9/-]*$/.test(value) ? value : !role ? '' : role === 'admin' ? '/admin' : '/dashboard';
}

function form(req, res, mode, error) {
  const values = { ...req.body };
  delete values.password;
  delete values.confirmPassword;
  const controls = fields('users', false).filter(([field]) =>
    ['name', 'email', 'department', 'graduationYear', 'company', 'jobTitle'].includes(field));
  controls.push(['role', 'Membership', ['student', 'alumni']]);
  res.set('Cache-Control', 'no-store').render('auth', {
    title: titles[mode], active: mode, mode, problem: error && errorText(error), values, controls,
    nextPath: returnTo(req.body?.next || req.query.next), token: req.body?.token || req.query.token || '',
  });
}

for (const mode of Object.keys(titles)) {
  const check = mode === 'logout' ? [signedIn] : [];
  router.get('/' + mode, ...check, (req, res) => form(req, res, mode));
  router.post(['/' + mode, '/api/auth/' + mode], ...check, async (req, res) => {
    const api = req.path.toLowerCase().startsWith('/api/');
    const body = req.body || {};
    res.set('Cache-Control', 'no-store');
    try {
      if (mode === 'logout') {
        await auth.logout(req.account.id);
        res.clearCookie(cookieName, cookieOptions);
        return api ? res.status(204).end() : res.redirect(303, '/');
      }
      const mail = req.app.locals.mail;
      if (mode === 'forgot-password') {
        await auth.recover(body, mail);
        const message = 'If the account exists, check your inbox for a link.';
        return api ? res.status(202).json({ message }) : res.render('confirmation', { title: titles[mode], message });
      }
      if (!api && mode !== 'login' && body.password !== body.confirmPassword) {
        throw HttpError.badRequest('Enter the same password twice');
      }
      if (mode === 'activate' || mode === 'reset-password') {
        await auth.consumeLink(body.token, mode === 'activate' ? 'activate' : 'reset', body.password);
        if (!api) res.clearCookie(cookieName, cookieOptions);
        return api ? res.status(204).end() : res.redirect(303, '/login');
      }
      const result = await auth[mode](body);
      if (mode === 'register') {
        result.verification = await mail.accountLink(result.user, 'verify');
        if (!api) res.cookie('alumni_mail', result.verification, { ...cookieOptions, maxAge: 60000 });
      }
      if (api) return res.status(mode === 'register' ? 201 : 200).json(result);
      res.cookie(cookieName, result.token, cookie);
      return res.redirect(303, returnTo(body.next, result.user.role));
    } catch (error) {
      if (api || !(error instanceof HttpError)) throw error;
      res.status(error.status);
      return form(req, res, mode, error);
    }
  });
}
router.get(['/verify-email', '/api/auth/verify-email'], async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method === 'HEAD') return res.status(204).end();
  await auth.consumeLink(req.query.token, 'verify');
  if (req.path.startsWith('/api/')) return res.status(204).end();
  res.render('confirmation', { title: 'Email verified', message: 'Your email is now verified.' });
});
router.get('/api/auth/me', signedIn, (req, res) => res.json(req.account));
module.exports = router;
