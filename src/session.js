'use strict';
// Server-side sessions: the browser holds a random token, the database holds only its SHA-256.
const db = require('./db');
const config = require('./config');
const { randomToken, sha256, safeEqual } = require('./crypto');
const { HttpError, wrap } = require('./http');

const COOKIE = config.production ? '__Host-tvms' : 'tvms_sid';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: config.production, path: '/' };
const { idleMinutes, maxHours, pendingMinutes } = config.session;

async function end(req, res) {
  const token = req.cookies[COOKIE];
  if (token) await db.query('DELETE FROM app_sessions WHERE token_hash=?', [sha256(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}

/** Issues a fresh token (rotation) at every change of sign-in stage. */
async function start(req, res, user, stage) {
  await end(req, res);
  const token = randomToken(), csrf = randomToken(24);
  const minutes = stage === 'FULL' ? maxHours * 60 : pendingMinutes;
  await db.query(
    `INSERT INTO app_sessions(token_hash,user_id,csrf_token,stage,expires_at,ip,user_agent)
     VALUES(?,?,?,?,NOW() + INTERVAL ? MINUTE,?,?)`,
    [sha256(token), user.user_id, csrf, stage, minutes, req.ip, String(req.get('user-agent') || '').slice(0, 200)]
  );
  res.cookie(COOKIE, token, cookieOptions);
  return csrf;
}

/** Loads the session (if any) and reads role and active flag fresh from the database. */
const load = wrap(async (req, res, next) => {
  const token = req.cookies[COOKIE];
  if (typeof token === 'string' && token.length < 100) {
    const hash = sha256(token);
    const [[row]] = await db.query(
      `SELECT s.token_hash, s.csrf_token, s.stage, u.user_id, u.username, u.role, u.officer_id, u.totp_enabled
       FROM app_sessions s JOIN app_users u ON u.user_id=s.user_id
       WHERE s.token_hash=? AND u.active=1 AND s.expires_at>NOW() AND s.last_seen>NOW() - INTERVAL ? MINUTE`,
      [hash, idleMinutes]
    );
    if (row) {
      req.session = row;
      await db.query('UPDATE app_sessions SET last_seen=NOW() WHERE token_hash=?', [hash]);
    }
  }
  next();
});

/** Requires a session in one of the given stages, plus the CSRF token on anything that changes data. */
const require_ = (...stages) => (req, res, next) => {
  const s = req.session;
  if (!s) return next(new HttpError(401, 'Your session has ended. Sign in again.'));
  if (!stages.includes(s.stage)) return next(new HttpError(403, 'Finish signing in first'));
  if (!['GET', 'HEAD'].includes(req.method) && !safeEqual(req.get('X-CSRF-Token') || '', s.csrf_token)) {
    return next(new HttpError(403, 'Security check failed. Reload the page.'));
  }
  next();
};
const role = (...roles) => (req, res, next) =>
  roles.includes(req.session.role) ? next() : next(new HttpError(403, 'Your role cannot do this'));

const purge = () => db.query(
  'DELETE FROM app_sessions WHERE expires_at<NOW() OR last_seen<NOW() - INTERVAL ? MINUTE', [idleMinutes]);

module.exports = { load, start, end, require: require_, role, purge };
