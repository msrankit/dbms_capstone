'use strict';
// Manage sign-in accounts (uses the MySQL administrator account).
const { connectAdmin, issuePassword, printCredentials } = require('./admin');

const USAGE = `
  npm run user -- list
  npm run user -- add <username> <admin|officer|analyst> [badge_no]
  npm run user -- reset <username>      new temporary password, unlock, clear 2-step verification
  npm run user -- disable <username>
  npm run user -- enable <username>

  Example:  npm run user -- add vikram officer GGM-104
`;

(async () => {
  const [command, username, role, badge] = process.argv.slice(2);
  const valid = command === 'list'
    || (['reset', 'disable', 'enable'].includes(command) && username)
    || (command === 'add' && /^[A-Za-z0-9_.-]{3,40}$/.test(username || '') && ['admin', 'officer', 'analyst'].includes(role));
  if (!valid) { console.log(USAGE); process.exit(1); }
  if (command === 'add' && role === 'officer' && !badge) throw new Error('Officers need a badge number, e.g. GGM-104');

  const conn = await connectAdmin();
  if (command === 'list') {
    const [rows] = await conn.query('SELECT username, role, active, totp_enabled two_step, last_login_at FROM tvms.app_users ORDER BY username');
    console.table(rows);
  } else if (command === 'add') {
    let officerId = null;
    if (badge) {
      const [[officer]] = await conn.query('SELECT officer_id FROM tvms.officers WHERE badge_no=?', [badge]);
      if (!officer) throw new Error(`No officer has badge ${badge}`);
      officerId = officer.officer_id;
    }
    try {
      printCredentials(username, await issuePassword(conn, username, role, officerId));
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new Error(`"${username}" already exists. Use: npm run user -- reset ${username}`);
      throw error;
    }
  } else if (command === 'reset') {
    printCredentials(username, await issuePassword(conn, username));
  } else {
    const active = command === 'enable' ? 1 : 0;
    const [r] = await conn.query('UPDATE tvms.app_users SET active=? WHERE username=?', [active, username]);
    if (!r.affectedRows) throw new Error(`No user called "${username}"`);
    if (!active) await conn.query('DELETE FROM tvms.app_sessions WHERE user_id IN (SELECT user_id FROM tvms.app_users WHERE username=?)', [username]);
    await conn.query('INSERT INTO tvms.audit_log(table_name,action_name,record_id,db_user,details) VALUES(?,?,NULL,CURRENT_USER(),?)',
      ['auth', active ? 'USER_ENABLE' : 'USER_DISABLE', username]);
    console.log(`User ${username} ${command}d.`);
  }
  await conn.end();
})().catch(error => { console.error(`\n[stopped] ${error.message}\n`); process.exit(1); });
