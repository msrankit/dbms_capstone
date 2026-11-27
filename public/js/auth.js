// Sign-in screens: password, two-step code, forced password change and authenticator setup.
import { api, setCsrf } from './api.js';
import { el, svgEl, form, field, $ } from './ui.js';

const lamp = (cls, cy) => svgEl('circle', { class: `lamp ${cls}`, cx: 42, cy, r: 23 });
const signal = () => svgEl('svg', { class: 'signal', viewBox: '-2 -2 88 274', 'data-state': 'amber', 'aria-hidden': 'true' },
  svgEl('rect', { x: 36, y: 190, width: 12, height: 80, fill: '#59636f' }),
  svgEl('rect', { x: 6, y: 0, width: 72, height: 200, rx: 24, fill: '#0d1116', stroke: '#59636f', 'stroke-width': 3 }),
  lamp('red', 40), lamp('amber', 100), lamp('green', 160));
const road = () => svgEl('svg', { class: 'road', viewBox: '0 0 600 320', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
  svgEl('polygon', { points: '236,0 292,0 520,320 -40,320', fill: '#2a323d' }),
  svgEl('path', { d: 'M236 0 -40 320M292 0 520 320', stroke: '#e9edf3', 'stroke-width': 4, fill: 'none', opacity: .7 }),
  ...[[12, 10, 2], [42, 20, 3.5], [88, 34, 6], [164, 54, 9], [262, 58, 13]].map(([y, h, w]) => {
    const centre = at => 264 - at * 0.075;
    return svgEl('polygon', { fill: '#f5b700', points: `${centre(y) - w / 3},${y} ${centre(y) + w / 3},${y} ${centre(y + h) + w},${y + h} ${centre(y + h) - w},${y + h}` });
  }));

const setSignal = state => $('.signal')?.setAttribute('data-state', state);

function frame(title, lead, ...content) {
  let panel = $('.auth-card');
  if (!panel) {
    panel = el('div', { class: 'auth-card' });
    $('#root').replaceChildren(el('div', { class: 'auth' },
      el('section', { class: 'auth-scene' },
        el('div', {}, el('h1', {}, 'Traffic violation management'),
          el('p', {}, 'Record violations, issue challans and track every payment from one secure desk.')),
        road(), signal()),
      el('main', { class: 'auth-panel' }, panel)));
  }
  panel.replaceChildren(el('div', {}, el('h2', {}, title), lead ? el('p', { class: 'lead' }, lead) : null), ...content.filter(Boolean));
  panel.querySelector('input')?.focus();
}

const guarded = handler => async (...args) => {
  setSignal('amber');
  try { await handler(...args); } catch (e) { setSignal('red'); throw e; }
};

const codeInput = (extra = {}) => el('input', {
  name: 'code', class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, maxlength: 19, ...extra
});

/** Shows the screen for the current stage, or hands over to the app. */
export function route(state, enterApp, message) {
  if (state) setCsrf(state.csrf);
  const proceed = next => {
    setSignal('green');
    if (next.stage === 'FULL') { setCsrf(next.csrf); setTimeout(() => enterApp(next), 350); }
    else route(next, enterApp);
  };
  const restart = el('button', { type: 'button', class: 'link-btn', onclick: async () => {
    await api('/auth/logout', 'POST', {}).catch(() => {});
    route(null, enterApp);
  } }, 'Start again');

  if (!state) {
    frame('Sign in', 'Use the account your administrator gave you.',
      message ? el('div', { class: 'form-error', role: 'alert' }, message) : null,
      form([
        field('Username', el('input', { name: 'username', autocomplete: 'username', required: true, maxlength: 40, autocapitalize: 'none', spellcheck: 'false' })),
        field('Password', el('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true, maxlength: 128 }))
      ], 'Sign in', guarded(async values => proceed(await api('/auth/login', 'POST', values)))));
  } else if (state.stage === 'MFA') {
    frame('Enter your code', 'Open your authenticator app and type the 6-digit code. A recovery code also works.',
      form([field('Verification code', codeInput({ inputmode: 'text' }))], 'Verify',
        guarded(async values => proceed(await api('/auth/mfa', 'POST', values))), restart));
  } else if (state.stage === 'PASSWORD') {
    frame('Choose your password', 'Replace the temporary password before you continue. Use at least 12 characters; a few unrelated words work well.',
      passwordForm('Save password', guarded(async values => proceed(await api('/auth/password', 'POST', values))), restart, 'Temporary password'));
  } else if (state.stage === 'ENROLL') {
    frame('Set up two-step verification', 'Administrator accounts need a second step at sign-in. Use Google Authenticator, Microsoft Authenticator or a similar app.',
      enrolment({ onDone: proceed, extra: restart }));
  }
}

export function passwordForm(label, submit, extra, currentLabel = 'Current password') {
  const input = (name, auto) => el('input', { name, type: 'password', autocomplete: auto, required: true, maxlength: 128, minlength: name === 'current' ? null : 12 });
  return form([
    field(currentLabel, input('current', 'current-password')),
    field('New password', input('next', 'new-password'), 'At least 12 characters'),
    field('Repeat new password', input('repeat', 'new-password'))
  ], label, async ({ current, next, repeat }, node) => {
    if (next !== repeat) throw new Error('The two new passwords do not match');
    await submit({ current, next }, node);
  }, extra);
}

/** QR code, confirmation code, then one-time recovery codes. */
export function enrolment({ onDone, password, extra }) {
  const holder = el('div', { class: 'form' });
  const begin = async () => {
    holder.replaceChildren(el('p', { class: 'muted' }, 'Preparing your code…'));
    try {
      const { qr, secret } = await api('/auth/2fa/setup', 'POST', { password });
      holder.replaceChildren(
        el('img', { class: 'qr', src: qr, alt: 'QR code for your authenticator app' }),
        el('p', { class: 'muted' }, 'Scan the code, or add this key by hand:'),
        el('div', { class: 'secret mono' }, secret),
        form([field('6-digit code from the app', codeInput({ maxlength: 6, pattern: '\\d{6}' }))], 'Turn on', async values => {
          const result = await api('/auth/2fa/enable', 'POST', values);
          setCsrf(result.csrf);
          holder.replaceChildren(
            el('h3', {}, 'Save your recovery codes'),
            el('p', {}, 'Each code signs you in once if you lose your phone. They are shown only now.'),
            el('ul', { class: 'codes' }, result.recoveryCodes.map(code => el('li', {}, code))),
            el('button', { class: 'btn', onclick: () => onDone(result) }, 'I have saved them'));
        }, extra));
      holder.querySelector('input').focus();
    } catch (e) {
      holder.replaceChildren(el('div', { class: 'form-error', role: 'alert' }, e.message),
        el('button', { class: 'btn', onclick: begin }, 'Try again'), extra || '');
    }
  };
  begin();
  return holder;
}
