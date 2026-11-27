import { api, setCsrf } from '../api.js';
import { enrolment, passwordForm } from '../auth.js';
import { el, when, field, form, openDialog, toast } from '../ui.js';

const browserName = agent => {
  const browser = [['Edg/', 'Edge'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']].find(([key]) => agent?.includes(key))?.[1] || 'Unknown browser';
  const system = ['Windows', 'Android', 'iPhone', 'Mac OS', 'Linux'].find(s => agent?.includes(s));
  return system ? `${browser} on ${system}` : browser;
};

export default async function security({ user, refresh, updateState }) {
  const sessions = await api('/auth/sessions');
  const panel = (title, ...content) => el('section', { class: 'panel stack' }, el('h2', {}, title), ...content);
  const apply = state => { setCsrf(state.csrf); updateState(state); };

  const turnOn = () => {
    const holder = el('div');
    const close = openDialog('Turn on two-step verification', holder);
    holder.append(form([field('Confirm your password', el('input', { type: 'password', name: 'password', required: true, autocomplete: 'current-password' }))],
      'Continue', async ({ password }) => {
        holder.replaceChildren(enrolment({ password, onDone: state => { apply(state); close(); toast('Two-step verification is on'); refresh(); } }));
      }));
  };
  const turnOff = () => {
    const close = openDialog('Turn off two-step verification', form([
      field('Password', el('input', { type: 'password', name: 'password', required: true, autocomplete: 'current-password' })),
      field('Code from your authenticator app', el('input', { name: 'code', required: true, autocomplete: 'one-time-code' }))
    ], 'Turn off', async values => {
      apply(await api('/auth/2fa/disable', 'POST', values));
      close();
      toast('Two-step verification is off');
      refresh();
    }));
  };

  return {
    title: 'Security', subtitle: 'Protect your account and see where you are signed in',
    body: el('div', { class: 'cols' },
      panel('Change password', passwordForm('Change password', async (values, node) => {
        apply(await api('/auth/password', 'POST', values));
        node.reset();
        toast('Password changed. Other sessions were signed out.');
        refresh();
      })),
      el('div', { class: 'stack' },
        panel('Two-step verification',
          el('p', {}, el('span', { class: `badge ${user.twoFactor ? 'green' : 'amber'}` }, user.twoFactor ? 'On' : 'Off')),
          el('p', {}, user.twoFactor ? 'A code from your authenticator app is needed at every sign-in.' : 'Add a code from your phone so a stolen password is not enough to sign in.'),
          el('div', {}, !user.twoFactor ? el('button', { class: 'btn', onclick: turnOn }, 'Turn on')
            : user.twoFactorRequired ? el('p', { class: 'muted' }, 'Required for administrator accounts.')
              : el('button', { class: 'btn danger', onclick: turnOff }, 'Turn off'))),
        panel('Signed-in sessions', el('div', {}, sessions.map(s => el('div', { class: 'session' },
          el('div', {}, el('strong', {}, browserName(s.user_agent)), el('span', { class: 'cell-sub' }, `Last active ${when(s.last_seen)} from ${s.ip}`)),
          s.is_current ? el('span', { class: 'badge green' }, 'This session')
            : el('button', { class: 'btn danger small', onclick: async () => {
              try { await api(`/auth/sessions/${s.id}`, 'DELETE'); toast('Session signed out'); refresh(); } catch (e) { toast(e.message, true); }
            } }, 'Sign out')))),
        el('p', { class: 'muted' }, 'You are signed out after 15 minutes without activity.'))))
  };
}
