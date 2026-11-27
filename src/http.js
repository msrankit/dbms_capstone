'use strict';
// Shared request helpers: errors, async wrapper, input validation, audit logging.
const db = require('./db');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; this.expose = true; }
}
const bad = message => new HttpError(400, message);

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(error => {
  if (error.code === 'ER_DUP_ENTRY') return next(new HttpError(409, 'That record already exists'));
  if (error.sqlState === '45000') return next(bad(error.sqlMessage));
  if (error.code === 'ER_NO_REFERENCED_ROW_2' || error.code === 'ER_CHECK_CONSTRAINT_VIOLATED') return next(bad('Invalid reference or value'));
  next(error);
});

const body = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};

const id = value => {
  if (!/^[1-9]\d{0,14}$/.test(String(value))) throw bad('Invalid id');
  return Number(value);
};
const optionalId = value => (value === '' || value == null) ? null : id(value);
const oneOf = (value, list, label) => {
  if (!list.includes(value)) throw bad(`Invalid ${label}`);
  return value;
};
const money = value => {
  const text = String(value ?? '').trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text) || Number(text) <= 0) throw bad('Enter an amount above 0 with at most 2 decimals');
  return Number(text);
};
const realDate = text => {
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const date = value => {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !realDate(text)) throw bad('Invalid date');
  return text;
};
const dateTime = value => {
  const match = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.exec(String(value ?? ''));
  if (!match || !realDate(match[1])) throw bad('Invalid date and time');
  return match[0].replace('T', ' ');
};

/** Appends to audit_log. Pass a transaction connection so the entry commits with the change. */
function audit(req, table, action, recordId, details = '', conn = db) {
  const actor = req.session ? req.session.username : req.actor || 'anonymous';
  return conn.query(
    'INSERT INTO audit_log(table_name,action_name,record_id,db_user,details) VALUES(?,?,?,?,?)',
    [table, action, recordId, `app:${actor}`, `${details} ip=${req.ip}`.trim().slice(0, 500)]
  );
}

module.exports = { HttpError, bad, wrap, body, id, optionalId, oneOf, money, date, dateTime, audit };
