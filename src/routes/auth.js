'use strict';
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const db = require('../db');
const config = require('../config');
const session = require('../session');
const c = require('../crypto');
const { HttpError, bad, wrap, body, audit } = require('../http');

const limiter = rateLimit({
  windowMs: 15 * 60000, limit: 20, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many failed attempts. Wait 15 minutes and try again.' }
});
const LOCKED_MESSAGE = `Sign-in failed. After ${config.lockout.attempts} wrong attempts an account is locked for ${config.lockout.minutes} minutes.`;

const findUser = async userId => (await db.query('SELECT * FROM app_users WHERE user_id=? AND active=1', [userId]))[0][0];

/**
 * Account lockout. An attempt is reserved BEFORE the secret is checked, so parallel guesses
 * cannot slip past the limit.
 */
async function reserveAttempt(userId) {
  await db.query('UPDATE app_users SET failed_attempts=0, locked_until=NULL WHERE user_id=? AND locked_until<=NOW()', [userId]);
  const [r] = await db.query(
    'UPDATE app_users SET failed_attempts=failed_attempts+1 WHERE user_id=? AND locked_until IS NULL AND failed_attempts<?',
    [userId, config.lockout.attempts]);
  return r.affectedRows === 1;
}
const refundAttempt = userId =>
  db.query('UPDATE app_users SET failed_attempts=GREATEST(failed_attempts,1)-1 WHERE user_id=?', [userId]);
const clearAttempts = userId =>
  db.query('UPDATE app_users SET failed_attempts=0, locked_until=NULL WHERE user_id=?', [userId]);

async function failedAttempt(req, userId, what) {
  const [r] = await db.query(
    'UPDATE app_users SET locked_until=NOW() + INTERVAL ? MINUTE WHERE user_id=? AND failed_attempts>=? AND locked_until IS NULL',
    [config.lockout.minutes, userId, config.lockout.attempts]);
  await audit(req, 'auth', 'LOGIN_FAILED', userId, what);
  if (r.affectedRows) await audit(req, 'auth', 'LOCKED', userId, 'too many wrong attempts');
}

/** Re-checks the signed-in user's password (for sensitive changes). */
async function confirmPassword(req, password) {
  const user = await findUser(req.session.user_id);
  if (!(await reserveAttempt(user.user_id))) throw new HttpError(429, LOCKED_MESSAGE);
  if (typeof password !== 'string' || password.length > 128 || !(await c.verifyPassword(password, user.password_hash))) {
    await failedAttempt(req, user.user_id, 'password confirmation');
    throw bad('Current password is wrong');
  }
  await refundAttempt(user.user_id);
  return user;
}

const nextStage = user => {
  if (user.must_change_password) return 'PASSWORD';
  if (config.requireAdmin2fa && user.role === 'admin' && !user.totp_enabled) return 'ENROLL';
  return 'FULL';
};

const profile = (user, stage, csrf) => ({
  stage, csrf,
  user: {
    username: user.username, role: user.role, twoFactor: !!user.totp_enabled,
    twoFactorRequired: config.requireAdmin2fa && user.role === 'admin'
  }
});

async function advance(req, res, user, stage) {
  const csrf = await session.start(req, res, user, stage);
  if (stage === 'FULL') {
    await db.query('UPDATE app_users SET last_login_at=NOW() WHERE user_id=?', [user.user_id]);
    req.actor = user.username;
  }
  return profile(user, stage, csrf);
}

/** Accepts a 6-digit authenticator code (single use) or a one-time recovery code. */
async function checkSecondFactor(req, user, code) {
  const value = String(code ?? '').trim();
  if (/^\d{6}$/.test(value)) {
    const step = c.matchTotp(c.decrypt(user.totp_secret, config.appKey), value, user.totp_last_step);
    if (!step) return false;
    const [r] = await db.query('UPDATE app_users SET totp_last_step=? WHERE user_id=? AND totp_last_step<?', [step, user.user_id, step]);
    return r.affectedRows === 1;
  }
  const codes = JSON.parse(user.recovery_codes || '[]');
  const hash = c.recoveryHash(value);
  if (!codes.includes(hash)) return false;
  const [r] = await db.query('UPDATE app_users SET recovery_codes=? WHERE user_id=? AND recovery_codes=?',
    [JSON.stringify(codes.filter(h => h !== hash)), user.user_id, user.recovery_codes]);
  if (r.affectedRows) await audit(req, 'auth', 'RECOVERY', user.user_id, 'recovery code used');
  return r.affectedRows === 1;
}

router.post('/login', limiter, wrap(async (req, res) => {
  const { username, password } = body(req);
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 40 || password.length > 128) {
    throw new HttpError(401, 'Wrong username or password');
  }
  const [[user]] = await db.query('SELECT * FROM app_users WHERE username=? AND active=1', [username.trim()]);
  const allowed = user ? await reserveAttempt(user.user_id) : true;
  const correct = await c.verifyPassword(password, user && allowed ? user.password_hash : null);
  if (!user || !allowed || !correct) {
    req.actor = user ? user.username : 'unknown';
    if (user && allowed) await failedAttempt(req, user.user_id, 'wrong password');
    else await audit(req, 'auth', 'LOGIN_FAILED', user ? user.user_id : null, user ? 'account locked' : 'unknown account');
    // One message for every failure, so account names cannot be discovered.
    throw new HttpError(401, LOCKED_MESSAGE.replace('Sign-in failed.', 'Wrong username or password.'));
  }
  req.actor = user.username;
  if (user.totp_enabled) {
    await refundAttempt(user.user_id); // keep earlier wrong codes counted
    return res.json(await advance(req, res, user, 'MFA'));
  }
  await clearAttempts(user.user_id);
  const stage = nextStage(user);
  await audit(req, 'auth', 'LOGIN', user.user_id, `stage=${stage}`);
  res.json(await advance(req, res, user, stage));
}));

router.post('/mfa', limiter, session.require('MFA'), wrap(async (req, res) => {
  const user = await findUser(req.session.user_id);
  req.actor = user.username;
  if (!(await reserveAttempt(user.user_id))) { await session.end(req, res); throw new HttpError(401, LOCKED_MESSAGE); }
  if (!(await checkSecondFactor(req, user, body(req).code))) {
    await failedAttempt(req, user.user_id, 'wrong verification code');
    throw bad('That code is not valid. Wait for a new code and try again.');
  }
  await clearAttempts(user.user_id);
  const stage = nextStage(user);
  await audit(req, 'auth', 'LOGIN', user.user_id, 'two-step verified');
  res.json(await advance(req, res, user, stage));
}));

router.get('/me', session.require('MFA', 'PASSWORD', 'ENROLL', 'FULL'), (req, res) =>
  res.json(profile(req.session, req.session.stage, req.session.csrf_token)));

router.post('/logout', wrap(async (req, res) => {
  if (req.session) {
    if (!c.safeEqual(req.get('X-CSRF-Token') || '', req.session.csrf_token)) throw new HttpError(403, 'Security check failed');
    await audit(req, 'auth', 'LOGOUT', req.session.user_id);
  }
  await session.end(req, res);
  res.json({ ok: true });
}));

router.post('/password', limiter, session.require('PASSWORD', 'FULL'), wrap(async (req, res) => {
  const { current, next } = body(req);
  const user = await confirmPassword(req, current);
  const problem = c.passwordProblem(next, user.username) || (next === current ? 'Choose a different password' : null);
  if (problem) throw bad(problem);
  await db.query('UPDATE app_users SET password_hash=?, must_change_password=0, password_changed_at=NOW() WHERE user_id=?',
    [await c.hashPassword(next), user.user_id]);
  await db.query('DELETE FROM app_sessions WHERE user_id=? AND token_hash<>?', [user.user_id, req.session.token_hash]);
  await audit(req, 'auth', 'PASSWORD', user.user_id, 'password changed');
  const fresh = await findUser(user.user_id);
  res.json(await advance(req, res, fresh, nextStage(fresh)));
}));

router.post('/2fa/setup', limiter, session.require('ENROLL', 'FULL'), wrap(async (req, res) => {
  const user = req.session.stage === 'FULL' ? await confirmPassword(req, body(req).password) : await findUser(req.session.user_id);
  if (user.totp_enabled) throw bad('Two-step verification is already on');
  const secret = c.newTotpSecret();
  await db.query('UPDATE app_users SET totp_secret=?, totp_last_step=0 WHERE user_id=?', [c.encrypt(secret, config.appKey), user.user_id]);
  const label = encodeURIComponent(`TVMS:${user.username}`);
  const url = `otpauth://totp/${label}?secret=${secret}&issuer=TVMS&algorithm=SHA1&digits=6&period=30`;
  res.json({ secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
}));

router.post('/2fa/enable', limiter, session.require('ENROLL', 'FULL'), wrap(async (req, res) => {
  const user = await findUser(req.session.user_id);
  if (user.totp_enabled || !user.totp_secret) throw bad('Start the setup again');
  const step = c.matchTotp(c.decrypt(user.totp_secret, config.appKey), String(body(req).code ?? '').trim(), 0);
  if (!step) throw bad('That code is not valid. Check that your phone clock is set automatically.');
  const recoveryCodes = c.newRecoveryCodes();
  await db.query('UPDATE app_users SET totp_enabled=1, totp_last_step=?, recovery_codes=? WHERE user_id=?',
    [step, JSON.stringify(recoveryCodes.map(c.recoveryHash)), user.user_id]);
  await db.query('DELETE FROM app_sessions WHERE user_id=? AND token_hash<>?', [user.user_id, req.session.token_hash]);
  await audit(req, 'auth', 'MFA_ON', user.user_id, 'two-step verification on');
  const fresh = await findUser(user.user_id);
  res.json({ ...(await advance(req, res, fresh, nextStage(fresh))), recoveryCodes });
}));

router.post('/2fa/disable', limiter, session.require('FULL'), wrap(async (req, res) => {
  if (config.requireAdmin2fa && req.session.role === 'admin') throw bad('Administrators must keep two-step verification on');
  const user = await confirmPassword(req, body(req).password);
  if (!user.totp_enabled) throw bad('Two-step verification is already off');
  if (!(await reserveAttempt(user.user_id))) throw new HttpError(429, LOCKED_MESSAGE);
  if (!(await checkSecondFactor(req, user, body(req).code))) {
    await failedAttempt(req, user.user_id, 'wrong verification code');
    throw bad('That code is not valid');
  }
  await clearAttempts(user.user_id);
  await db.query('UPDATE app_users SET totp_enabled=0, totp_secret=NULL, recovery_codes=NULL, totp_last_step=0 WHERE user_id=?', [user.user_id]);
  await db.query('DELETE FROM app_sessions WHERE user_id=? AND token_hash<>?', [user.user_id, req.session.token_hash]);
  await audit(req, 'auth', 'MFA_OFF', user.user_id, 'two-step verification off');
  const fresh = await findUser(user.user_id);
  res.json(await advance(req, res, fresh, 'FULL'));
}));

router.get('/sessions', session.require('FULL'), wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT LEFT(token_hash,16) id, created_at, last_seen, ip, user_agent, token_hash=? is_current
     FROM app_sessions WHERE user_id=? AND stage='FULL' AND expires_at>NOW() AND last_seen>NOW() - INTERVAL ? MINUTE
     ORDER BY last_seen DESC`,
    [req.session.token_hash, req.session.user_id, config.session.idleMinutes]);
  res.json(rows);
}));

router.delete('/sessions/:id', session.require('FULL'), wrap(async (req, res) => {
  if (!/^[0-9a-f]{16}$/.test(req.params.id)) throw bad('Invalid session');
  const [r] = await db.query('DELETE FROM app_sessions WHERE user_id=? AND LEFT(token_hash,16)=? AND token_hash<>?',
    [req.session.user_id, req.params.id, req.session.token_hash]);
  if (r.affectedRows) await audit(req, 'auth', 'SESSION_END', req.session.user_id, 'signed out another session');
  res.json({ ok: true });
}));

module.exports = router;
