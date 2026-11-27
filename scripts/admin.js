'use strict';
// Helpers for the command-line tools, which connect with the MySQL administrator account.
const fs = require('fs');
const readline = require('readline');
const mysql = require('mysql2/promise');
const config = require('../src/config');
const { hashPassword, temporaryPassword } = require('../src/crypto');

function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
    rl._writeToOutput = () => {}; // do not echo the password
  });
}

async function connectAdmin() {
  const user = process.env.DB_ADMIN_USER || 'root';
  let password = process.env.DB_ADMIN_PASSWORD || '';
  if (!password && process.stdin.isTTY) {
    password = await askHidden(`MySQL password for "${user}" (typing stays hidden): `);
  }
  try {
    return await mysql.createConnection({ host: config.db.host, port: config.db.port, user, password, dateStrings: true });
  } catch (error) {
    if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      throw new Error(`MySQL rejected the password for "${user}". Check DB_ADMIN_PASSWORD in the .env file.`);
    }
    if (['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND'].includes(error.code)) {
      throw new Error(`No MySQL server answered at ${config.db.host}:${config.db.port}. Start the MySQL service and try again.`);
    }
    throw error;
  }
}

/** Splits a .sql file into statements, understanding the DELIMITER command. */
async function runSqlFile(conn, file) {
  let delimiter = ';', buffer = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    const change = /^DELIMITER\s+(\S+)/i.exec(trimmed);
    if (change) { delimiter = change[1]; continue; }
    if (!buffer.length && (!trimmed || trimmed.startsWith('--'))) continue;
    buffer.push(line);
    if (trimmed.endsWith(delimiter)) {
      await conn.query(buffer.join('\n').trimEnd().slice(0, -delimiter.length));
      buffer = [];
    }
  }
  if (buffer.join('').trim()) await conn.query(buffer.join('\n'));
}

/** Creates a user, or resets an existing one, with a one-time temporary password. */
async function issuePassword(conn, username, role, officerId = null) {
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  if (role) {
    await conn.query('INSERT INTO tvms.app_users(username,password_hash,role,officer_id,must_change_password) VALUES(?,?,?,?,1)',
      [username, hash, role, officerId]);
  } else {
    const [r] = await conn.query(
      `UPDATE tvms.app_users SET password_hash=?, must_change_password=1, failed_attempts=0, locked_until=NULL,
       totp_enabled=0, totp_secret=NULL, totp_last_step=0, recovery_codes=NULL WHERE username=?`, [hash, username]);
    if (!r.affectedRows) throw new Error(`No user called "${username}"`);
    await conn.query('DELETE FROM tvms.app_sessions WHERE user_id IN (SELECT user_id FROM tvms.app_users WHERE username=?)', [username]);
  }
  await conn.query('INSERT INTO tvms.audit_log(table_name,action_name,record_id,db_user,details) VALUES(?,?,NULL,CURRENT_USER(),?)',
    ['auth', role ? 'USER_CREATE' : 'USER_RESET', `${username}${role ? ` as ${role}` : ''}`]);
  return password;
}

function printCredentials(username, password) {
  console.log('\n  Sign in with');
  console.log(`    Username:            ${username}`);
  console.log(`    Temporary password:  ${password}`);
  console.log('  Copy it now: it is shown only once. You will choose your own password at first sign-in.\n');
}

module.exports = { connectAdmin, runSqlFile, issuePassword, printCredentials };
