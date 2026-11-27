'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
require('dotenv').config({ path: ENV_FILE, quiet: true });

const env = process.env;
const production = env.NODE_ENV === 'production';

module.exports = {
  ROOT,
  ENV_FILE,
  production,
  port: Number(env.PORT) || 3000,
  appOrigin: (env.APP_ORIGIN || '').replace(/\/+$/, ''),
  requireAdmin2fa: env.REQUIRE_ADMIN_2FA !== 'false',
  appKey: env.APP_KEY || '',
  db: {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT) || 3306,
    user: env.DB_USER || 'tvms_app',
    password: env.DB_PASSWORD || '',
    database: 'tvms'
  },
  session: { idleMinutes: 15, maxHours: 8, pendingMinutes: 10 },
  lockout: { attempts: 5, minutes: 15 }
};
