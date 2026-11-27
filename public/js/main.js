import { api, setCsrf, whenSignedOut } from './api.js';
import { route } from './auth.js';
import { $, el, icon, toast, closeDialogs } from './ui.js';
import dashboard from './views/dashboard.js';
import violations from './views/violations.js';
import challans from './views/challans.js';
import { payments, reports, audit } from './views/records.js';
import security from './views/security.js';

const ALL = ['admin', 'officer', 'analyst'];
const PAGES = {
  overview: { label: 'Overview', roles: ALL, view: dashboard },
  violations: { label: 'Violations', roles: ALL, view: violations, icon: 'violation' },
  challans: { label: 'Challans', roles: ALL, view: challans, icon: 'challan' },
  payments: { label: 'Payments', roles: ['admin', 'analyst'], view: payments, icon: 'payment' },
  reports: { label: 'Reports', roles: ['admin', 'analyst'], view: reports, icon: 'report' },
  audit: { label: 'Audit log', roles: ['admin'], view: audit },
  security: { label: 'Security', roles: ALL, view: security }
};
const IDLE_MS = 15 * 60000;
let user = null, renderCount = 0, lastActivity = Date.now(), lastPing = Date.now();

function toggleTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('tvms-theme', root.dataset.theme); } catch { /* not saved */ }
}

function showSignIn(message) {
  user = null;
  setCsrf('');
  closeDialogs();
  $('.print-only')?.remove();
  $('#tip').hidden = true;
  history.replaceState(null, '', location.pathname);
  $('#root').replaceChildren();
  route(null, enterApp, message);
}

async function signOut(message) {
  await api('/auth/logout', 'POST', {}).catch(() => {});
  showSignIn(message);
}

function enterApp(state) {
  user = state.user;
  lastActivity = lastPing = Date.now();
  const shell = el('div', { class: 'shell' });
  const menu = open => shell.classList.toggle('menu-open', open);
  const brand = () => el('div', { class: 'brand' }, el('img', { src: 'favicon.svg', alt: '' }), 'TVMS');
  shell.append(
    el('div', { class: 'topbar' }, el('button', { class: 'icon-btn', 'aria-label': 'Open menu', onclick: () => menu(true) }, icon('menu')), brand()),
    el('div', { class: 'scrim', onclick: () => menu(false) }),
    el('aside', { class: 'side' }, brand(),
      el('nav', { class: 'nav', 'aria-label': 'Main' }, Object.entries(PAGES).filter(([, p]) => p.roles.includes(user.role))
        .map(([key, p]) => el('a', { href: `#/${key}`, 'data-page': key, onclick: () => menu(false) }, icon(p.icon || key), p.label))),
      el('div', { class: 'side-user' }, el('div', {}, el('strong', {}, user.username), el('small', {}, user.role)),
        el('button', { class: 'icon-btn', 'aria-label': 'Switch light or dark theme', title: 'Light or dark', onclick: toggleTheme }, icon('theme')),
        el('button', { class: 'icon-btn', 'aria-label': 'Sign out', title: 'Sign out', onclick: () => signOut() }, icon('logout')))),
    el('main', { class: 'main', id: 'view' }));
  $('#root').replaceChildren(shell);
  render();
}

async function render() {
  if (!user) return;
  const [, name = 'overview', argument] = location.hash.split('/');
  const key = PAGES[name]?.roles.includes(user.role) ? name : 'overview';
  const ticket = ++renderCount;
  closeDialogs();
  $('#tip').hidden = true;
  document.querySelectorAll('.nav a').forEach(a => a.dataset.page === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const main = $('#view');
  try {
    const page = await PAGES[key].view({ user, argument, refresh: render, updateState: state => { Object.assign(user, state.user); } });
    if (ticket !== renderCount || !user) return;
    document.title = `${page.title} – TVMS`;
    main.replaceChildren(el('div', { class: 'page-head' }, el('div', {}, el('h1', {}, page.title), el('p', {}, page.subtitle)), page.actions), page.body);
  } catch (e) {
    if (ticket !== renderCount || !user) return;
    main.replaceChildren(el('div', { class: 'panel stack' }, el('h2', {}, 'This page did not load'), el('p', {}, e.message),
      el('div', {}, el('button', { class: 'btn', onclick: render }, 'Try again'))));
    toast(e.message, true);
  }
}

addEventListener('hashchange', () => { scrollTo(0, 0); render(); });
['pointerdown', 'keydown', 'scroll'].forEach(type => addEventListener(type, () => { lastActivity = Date.now(); }, { passive: true }));
// Sign out when idle; while the person is active, keep the server session alive.
setInterval(() => {
  if (!user) return;
  if (Date.now() - lastActivity >= IDLE_MS) signOut('You were signed out after 15 minutes without activity.');
  else if (lastActivity > lastPing && Date.now() - lastPing > 4 * 60000) { lastPing = Date.now(); api('/auth/me').catch(() => {}); }
}, 20000);
whenSignedOut(message => { if (user) showSignIn(message); });

api('/auth/me').then(state => {
  setCsrf(state.csrf);
  if (state.stage === 'FULL') enterApp(state); else route(state, enterApp);
}).catch(() => route(null, enterApp));
