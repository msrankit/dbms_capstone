'use strict';
// One command that prepares the local MySQL database:  npm run setup
// Add "-- --reset" to erase the tvms database and start again with the sample data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const mysql = require('mysql2/promise');
const config = require('../src/config');
const { connectAdmin, runSqlFile, issuePassword, printCredentials } = require('./admin');

const sql = name => path.join(config.ROOT, 'sql', name);
const CORE = ['drivers', 'vehicles', 'officers', 'locations', 'violation_types', 'violations', 'challans', 'evidence', 'payments', 'audit_log'];
const NEW_COLUMNS = {
  failed_attempts: 'INT NOT NULL DEFAULT 0', locked_until: 'DATETIME NULL', must_change_password: 'BOOLEAN NOT NULL DEFAULT FALSE',
  password_changed_at: 'DATETIME NULL', totp_enabled: 'BOOLEAN NOT NULL DEFAULT FALSE', totp_secret: 'VARCHAR(255) NULL',
  totp_last_step: 'BIGINT NOT NULL DEFAULT 0', recovery_codes: 'TEXT NULL', last_login_at: 'DATETIME NULL'
};

function saveEnv(values) {
  const file = config.ENV_FILE;
  let text = fs.readFileSync(fs.existsSync(file) ? file : path.join(config.ROOT, '.env.example'), 'utf8');
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}='${value}'`, pattern = new RegExp(`^${key}=.*$`, 'm');
    text = pattern.test(text) ? text.replace(pattern, () => line) : `${text.trimEnd()}\n${line}\n`;
  }
  fs.writeFileSync(file, text, { mode: 0o600 });
}

const confirm = question => new Promise(resolve => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.once('close', () => resolve('')); // no keyboard input counts as "cancel"
  rl.question(question, a => { resolve(a.trim()); rl.close(); });
});

(async () => {
  console.log('\nTVMS setup\n');
  if (!fs.existsSync(config.ENV_FILE)) saveEnv({});
  const appUser = config.db.user;
  if (!/^[A-Za-z0-9_]{1,32}$/.test(appUser) || appUser === (process.env.DB_ADMIN_USER || 'root') || appUser === 'root') {
    throw new Error('DB_USER must be a separate account name such as tvms_app, never root.');
  }

  const conn = await connectAdmin();
  const [[{ version }]] = await conn.query('SELECT VERSION() version');
  if (parseInt(version, 10) < 8 || /mariadb/i.test(version)) throw new Error(`MySQL 8.0 or newer is required (found ${version}).`);
  console.log(`[ok] Connected to MySQL ${version}`);

  if (process.argv.includes('--reset')) {
    const answer = await confirm('This ERASES every record in the "tvms" database. Type tvms to continue: ');
    if (answer !== 'tvms') throw new Error('Reset cancelled. Nothing was changed.');
    await conn.query('DROP DATABASE IF EXISTS tvms');
  }

  const [tables] = await conn.query("SELECT TABLE_NAME name FROM information_schema.TABLES WHERE TABLE_SCHEMA='tvms'");
  const present = CORE.filter(t => tables.some(row => row.name === t));
  if (!present.length) {
    await runSqlFile(conn, sql('01_schema_objects.sql'));
    try {
      await runSqlFile(conn, sql('02_seed_data.sql'));
    } catch (error) {
      throw new Error(`Sample data failed to load: ${error.message}. Run: npm run setup -- --reset`);
    }
    console.log('[ok] Database "tvms" created with sample data');
  } else if (present.length === CORE.length) {
    console.log('[ok] Existing "tvms" database kept (your data is unchanged)');
  } else {
    throw new Error('The "tvms" database is only partly created. Run: npm run setup -- --reset');
  }

  await runSqlFile(conn, sql('05_app_security.sql'));
  const [columns] = await conn.query("SELECT COLUMN_NAME name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='tvms' AND TABLE_NAME='app_users'");
  for (const [name, type] of Object.entries(NEW_COLUMNS)) {
    if (!columns.some(c => c.name === name)) await conn.query(`ALTER TABLE tvms.app_users ADD COLUMN ${name} ${type}`);
  }
  await conn.query('ALTER TABLE tvms.app_users MODIFY password_hash VARCHAR(255) NOT NULL');
  console.log('[ok] Security tables and audit protection ready');

  // Website database account with a random password and minimum rights.
  const appPassword = config.db.password.length >= 20 ? config.db.password : `Tv!${crypto.randomBytes(24).toString('base64url')}9a`;
  const grants = fs.readFileSync(sql('06_app_grants.sql'), 'utf8')
    .split('\n').filter(l => !l.startsWith('--')).join('\n').split(';').map(s => s.trim()).filter(Boolean);
  for (const host of ['localhost', '127.0.0.1', '::1']) {
    const account = `${conn.escape(appUser)}@${conn.escape(host)}`;
    await conn.query(`CREATE USER IF NOT EXISTS ${account} IDENTIFIED BY ${conn.escape(appPassword)}`);
    await conn.query(`ALTER USER ${account} IDENTIFIED BY ${conn.escape(appPassword)}`);
    await conn.query(`REVOKE ALL PRIVILEGES, GRANT OPTION FROM ${account}`);
    for (const grant of grants) await conn.query(grant.replace(/__APP__/g, () => account));
  }
  const appKey = /^[0-9a-f]{64}$/i.test(config.appKey) ? config.appKey : crypto.randomBytes(32).toString('hex');
  saveEnv({ DB_PASSWORD: appPassword, APP_KEY: appKey });
  const test = await mysql.createConnection({ ...config.db, password: appPassword });
  await test.query('SELECT COUNT(*) FROM violations');
  await test.end();
  console.log(`[ok] Limited database account "${appUser}" ready; keys saved to .env`);

  // First administrator
  const [admins] = await conn.query("SELECT username, password_hash FROM tvms.app_users WHERE role='admin' AND active=1 ORDER BY user_id");
  if (!admins.some(a => a.password_hash.startsWith('scrypt$'))) {
    const name = admins.length ? admins[0].username : 'admin';
    const [[taken]] = await conn.query('SELECT 1 FROM tvms.app_users WHERE username=?', [name]);
    if (taken && !admins.length) throw new Error('A non-admin or disabled user is called "admin". Run: npm run user -- add <newname> admin');
    printCredentials(name, await issuePassword(conn, name, taken ? null : 'admin'));
  } else {
    console.log('[ok] Administrator account already exists (forgot it? npm run user -- reset <name>)');
  }
  const [old] = await conn.query("SELECT username FROM tvms.app_users WHERE password_hash NOT LIKE 'scrypt$%'");
  if (old.length) console.log(`Note: these accounts from the old version need "npm run user -- reset <name>": ${old.map(u => u.username).join(', ')}`);

  await conn.end();
  console.log('Setup finished. For safety you may now empty DB_ADMIN_PASSWORD in .env.');
  console.log('Next:  npm start\n');
})().catch(error => { console.error(`\n[stopped] ${error.message}\n`); process.exit(1); });
