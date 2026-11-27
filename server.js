'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const config = require('./src/config');
const db = require('./src/db');
const session = require('./src/session');
const { HttpError } = require('./src/http');

if (!/^[0-9a-f]{64}$/i.test(config.appKey) || !config.db.password) {
  console.error('\nThe app is not set up yet. Run:  npm run setup\n');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
if (config.production) app.set('trust proxy', 1);

// Only answer to our own host names (blocks DNS-rebinding attacks on local servers).
const origins = [`http://localhost:${config.port}`, `http://127.0.0.1:${config.port}`];
if (config.appOrigin) origins.push(config.appOrigin);
const hosts = new Set(origins.map(o => new URL(o).host));
app.use((req, res, next) => hosts.has(req.headers.host) ? next() : res.status(421).send('Unknown host'));

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], fontSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], formAction: ["'self'"], baseUri: ["'none'"],
      frameAncestors: ["'none'"], objectSrc: ["'none'"]
    }
  },
  strictTransportSecurity: config.production ? { maxAge: 31536000, includeSubDomains: true } : false,
  referrerPolicy: { policy: 'no-referrer' }
}));
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  next();
});

const api = express.Router();
api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.use(rateLimit({ windowMs: 60000, limit: 240, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many requests. Slow down.' } }));
// Cross-site request defence: same origin, a custom header, and (after sign-in) a per-session CSRF token.
api.use((req, res, next) => {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  const origin = req.get('origin'), site = req.get('sec-fetch-site');
  if ((origin && !origins.includes(origin)) || (site && !['same-origin', 'none'].includes(site)) || req.get('X-TVMS') !== '1') {
    return next(new HttpError(403, 'Security check failed'));
  }
  next();
});
api.use(express.json({ limit: '10kb' }));
api.use(cookieParser());
api.use(session.load);
api.use('/auth', require('./src/routes/auth'));
api.use(require('./src/routes/data'));
api.use((req, res) => res.status(404).json({ error: 'Not found' }));
api.use((err, req, res, next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(new Date().toISOString(), err);
  const message = err.expose && err instanceof HttpError ? err.message : status === 500 ? 'Something went wrong on the server' : 'Invalid request';
  res.status(status).json({ error: message });
});
app.use('/api', api);
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'ignore' }));
app.use((req, res) => res.status(404).type('text').send('Not found'));

(async () => {
  try {
    await db.query('SELECT 1 FROM app_sessions LIMIT 1');
  } catch (error) {
    console.error(`\nCannot use the database (${error.code || error.message}).`);
    console.error(error.code === 'ECONNREFUSED' ? 'Start the MySQL service, then try again.\n' : 'Run:  npm run setup\n');
    process.exit(1);
  }
  await session.purge();
  setInterval(() => session.purge().catch(e => console.error(e.message)), 5 * 60000).unref();
  // Listens on this computer only. For other devices, put an HTTPS reverse proxy in front.
  app.listen(config.port, '127.0.0.1', () => console.log(`\nTVMS is running at http://localhost:${config.port}\n`))
    .on('error', e => {
      console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is busy. Change PORT in .env.` : e.message);
      process.exit(1);
    });
})();
