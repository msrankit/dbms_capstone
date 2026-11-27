'use strict';
// Password hashing, TOTP (RFC 6238) and secret encryption, using only Node's built-in crypto.
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

// OWASP-recommended scrypt cost: N=2^17, r=8, p=1
const COST = { logN: 17, r: 8, p: 1, length: 32 };
const derive = (password, salt, logN, r, p, length) =>
  scrypt(password.normalize('NFKC'), salt, length, { N: 2 ** logN, r, p, maxmem: 256 * 1024 * 1024 });

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt, COST.logN, COST.r, COST.p, COST.length);
  return ['scrypt', COST.logN, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join('$');
}

const DUMMY_HASH = ['scrypt', COST.logN, COST.r, COST.p,
  crypto.randomBytes(16).toString('base64'), crypto.randomBytes(32).toString('base64')].join('$');

/** Always does the full work, even for unknown users, so timing does not reveal which accounts exist. */
async function verifyPassword(password, stored) {
  const real = typeof stored === 'string' && stored.startsWith('scrypt$');
  const [, logN, r, p, salt, hash] = (real ? stored : DUMMY_HASH).split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), +logN, +r, +p, expected.length);
  return crypto.timingSafeEqual(actual, expected) && real;
}

const COMMON = ['password', 'passw0rd', 'qwerty', 'letmein', 'welcome', 'admin123', 'iloveyou', '123456', 'changeme', 'traffic123'];

function passwordProblem(password, username = '') {
  if (typeof password !== 'string' || password.length < 12) return 'Use at least 12 characters';
  if (password.length > 128) return 'Use at most 128 characters';
  const lower = password.toLowerCase();
  if (username && lower.includes(username.toLowerCase())) return 'Password must not contain your username';
  if (COMMON.some(word => lower.includes(word))) return 'Password contains a very common word or pattern';
  if (new Set(password).size < 5) return 'Password repeats too few characters';
  return null;
}

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---- Encryption at rest (AES-256-GCM) ----
function keyFrom(hex) {
  if (!/^[0-9a-f]{64}$/i.test(hex || '')) throw new Error('APP_KEY must be 64 hex characters. Run: npm run setup');
  return Buffer.from(hex, 'hex');
}
function encrypt(text, hexKey) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(hexKey), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
function decrypt(payload, hexKey) {
  const raw = Buffer.from(payload, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(hexKey), raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

// ---- TOTP ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buffer) {
  let bits = 0, value = 0, out = '';
  for (const byte of buffer) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return bits ? out + B32[(value << (5 - bits)) & 31] : out;
}
function base32Decode(text) {
  let bits = 0, value = 0;
  const bytes = [];
  for (const char of text.toUpperCase()) {
    const index = B32.indexOf(char);
    if (index < 0) continue;
    value = ((value << 5) | index) & 0xffff;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function totpAt(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}
/** Returns the matching time step (allowing 30s clock drift), or null. Steps already used are rejected. */
function matchTotp(secret, code, lastStep = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current - 1, current, current + 1]) {
    if (step > lastStep && safeEqual(totpAt(secret, step), code)) return step;
  }
  return null;
}
const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
const newRecoveryCodes = () => Array.from({ length: 8 }, () => crypto.randomBytes(8).toString('hex').match(/.{4}/g).join('-'));
const recoveryHash = code => sha256(String(code).toLowerCase().replace(/[^0-9a-f]/g, ''));
const temporaryPassword = () => 'Tv-' + randomToken(12) + '-7q';

module.exports = {
  hashPassword, verifyPassword, passwordProblem, randomToken, sha256, safeEqual, encrypt, decrypt,
  totpAt, matchTotp, newTotpSecret, newRecoveryCodes, recoveryHash, temporaryPassword, base32Encode
};
