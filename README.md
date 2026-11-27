# TVMS – Traffic Violation Management System

Node.js, Express and MySQL 8. Runs on your own computer with your local database.

## Run it on Windows

You need [Node.js](https://nodejs.org) (LTS, 20 or newer) and a running MySQL 8 server.

1. Unzip the folder.
2. Open the file `.env` in Notepad. Type your MySQL **root password** between the quotes and save:

       DB_ADMIN_PASSWORD='your password here'

   The other database settings already match your Workbench connection (`localhost`, port `3306`, user `root`).
   If your password contains a single quote `'`, use double quotes around it instead.
3. Double-click **setup.bat**. It creates the database, the security tables and a limited database account.
   It then prints the username `admin` and a **temporary password**. Copy it.
4. Double-click **start.bat** and open <http://localhost:3000>.
5. Sign in, choose your own password, then scan the QR code with Google Authenticator or Microsoft Authenticator.
   Save the recovery codes.
6. Optional but recommended: open `.env` again and empty `DB_ADMIN_PASSWORD`. The website never uses it.

Mac or Linux: `npm ci`, `npm run setup`, `npm start`.

You do not need to run any SQL by hand in Workbench. To look at the data there, connect as usual and open the `tvms` schema.

## Add more users

Open a terminal in the folder (in File Explorer, type `cmd` in the address bar):

    npm run user -- add vikram officer GGM-104
    npm run user -- add analyst1 analyst
    npm run user -- list
    npm run user -- reset vikram
    npm run user -- disable vikram

If `DB_ADMIN_PASSWORD` is empty, these commands ask for it (typing stays hidden).

| Role | Can do |
|---|---|
| admin | Everything: review cases, issue challans, record payments, reports, audit log |
| officer | View, and record violations under their own badge |
| analyst | Read only, including payments and reports |

## Problems

| Message | Fix |
|---|---|
| MySQL rejected the password | Check `DB_ADMIN_PASSWORD` in `.env` |
| No MySQL server answered | Press Win+R, run `services.msc`, start the `MySQL80` (or `MySQL84`) service |
| Port 3000 is busy | Change `PORT` in `.env` |
| Code is not valid | Set your phone's date and time to automatic |
| Lost phone and recovery codes | `npm run user -- reset admin` |
| Account locked | Wait 15 minutes, or reset the user |
| Start the database again from zero | `npm run setup -- --reset` (**erases all records**) |

Do not want two-step verification while developing? Set `REQUIRE_ADMIN_2FA=false` and restart.
Keep it on for real use.

## Security

- Passwords hashed with scrypt; at least 12 characters; temporary passwords must be changed.
- Two-step verification (TOTP), required for administrators; secrets encrypted with AES-256-GCM; one-time recovery codes.
- Account lockout after 5 wrong attempts, plus rate limits per address.
- Server-side sessions (only token hashes stored), new token at each sign-in step, 15 minute idle and 8 hour maximum,
  sign out other devices.
- CSRF token, same-origin and host-name checks, strict Content Security Policy, no inline scripts, no outside resources.
- Parameterised SQL and input validation. The interface never inserts data as HTML. CSV export blocks spreadsheet formulas.
- The website's database account cannot delete records, change fines or amounts paid, create users or change roles.
- Payments run in a transaction with row locks and cannot be submitted twice.
- The audit log is append-only (database triggers).
- The server listens only on this computer.

No system is completely secure. Before using real citizen data or putting it online: serve it over HTTPS through a
reverse proxy (set `NODE_ENV=production` and `APP_ORIGIN`), require TLS to a remote database, take backups, keep
packages updated (`npm audit`) and have an independent security test. The data in `.env` is secret: never share it or
upload it to GitHub. Payments are *recorded*, not charged; there is no payment gateway.

## Files

    server.js            web server and security headers
    src/                 configuration, sessions, cryptography, API routes
    public/              the interface (HTML, CSS, JavaScript, bundled Overpass fonts, SIL OFL licence)
    scripts/             setup and user management
    sql/01–04            your schema, sample data, queries and transaction demo (unchanged)
    sql/05–06            security tables, triggers and database rights

`sql/04_transactions_concurrency.sql` is a classroom demo that changes a challan's amount; run it only on sample data.
