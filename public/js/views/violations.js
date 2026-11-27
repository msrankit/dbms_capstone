import { api } from '../api.js';
import { el, icon, inr, when, words, day, badge, severity, plate, twoLine, details, field, select, form, openDialog, listView, toast, localDate, pad } from '../ui.js';

const STATUSES = ['RECORDED', 'UNDER_REVIEW', 'CONFIRMED', 'DISMISSED'];

async function recordViolation(user, refresh) {
  const L = await api('/lookups');
  const choose = ([value, label]) => [value, label];
  const blank = label => ['', label];
  const driver = select('driver_id', [blank('Not identified'), ...L.drivers.map(d => [d.driver_id, `${d.full_name} (${d.licence_no})`])]);
  const vehicle = select('vehicle_id', [blank('Choose a vehicle'), ...L.vehicles.map(v => [v.vehicle_id, `${v.registration_no} – ${v.make_model || 'Vehicle'}`])], {
    required: true,
    onchange: e => { driver.value = L.vehicles.find(v => String(v.vehicle_id) === e.target.value)?.owner_driver_id ?? ''; }
  });
  const now = new Date();
  const stamp = `${localDate(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const close = openDialog('Record violation', form([
    field('Vehicle', vehicle),
    field('Driver', driver, 'Filled with the registered owner. Change it if someone else was driving.'),
    field('Violation', select('violation_type_id', [blank('Choose a violation'), ...L.types.map(t => [t.violation_type_id, `${t.violation_name} – ${inr(t.base_fine)}`])], { required: true })),
    field('Location', select('location_id', [blank('Choose a location'), ...L.locations.map(l => choose([l.location_id, `${l.location_name}, ${l.city}`]))], { required: true })),
    user.role === 'admin' ? field('Officer', select('officer_id', [blank('No officer'), ...L.officers.map(o => [o.officer_id, `${o.full_name} (${o.badge_no})`])])) : null,
    field('Date and time', el('input', { type: 'datetime-local', name: 'occurred_at', value: stamp, max: stamp, required: true })),
    field('Notes', el('textarea', { name: 'notes', maxlength: 500, placeholder: 'What was observed' }))
  ], 'Record violation', async values => {
    await api('/violations', 'POST', values);
    close();
    toast('Violation recorded');
    refresh();
  }), { drawer: true });
}

async function showViolation(row, user, refresh) {
  const v = await api(`/violations/${row.violation_id}`);
  let actions = null;
  const done = message => { close(); toast(message); refresh(); };

  if (user.role === 'admin' && !v.challan_id) {
    actions = el('div', { class: 'block' },
      el('h3', {}, 'Review'),
      form([field('Status', select('status', STATUSES.map(s => [s, words(s), s === v.status])))], 'Update status', async values => {
        await api(`/violations/${v.violation_id}/status`, 'PATCH', values);
        done('Status updated');
      }),
      v.status === 'CONFIRMED' ? el('div', { class: 'block' }, el('h3', {}, `Issue challan for ${inr(v.base_fine)}`),
        form([field('Due date', el('input', { type: 'date', name: 'due_date', required: true, min: localDate(), value: localDate(new Date(Date.now() + 30 * 864e5)) }))],
          'Issue challan', async values => {
            await api('/challans', 'POST', { violation_id: v.violation_id, ...values });
            done('Challan issued');
          })) : null);
  }

  const close = openDialog(`Violation #${v.violation_id}`, [
    el('div', { class: 'actions' }, plate(v.registration_no, true), badge(v.status)),
    details([
      ['Violation', severity(v.severity, v.violation_name)], ['Base fine', inr(v.base_fine)],
      ['Vehicle', [v.make_model, words(v.vehicle_type)].filter(Boolean).join(', ')],
      ['Driver', v.driver || 'Not identified'],
      v.driver && ['Licence', el('span', {}, v.licence_no, ' ', badge(v.licence_status))],
      ['Location', `${v.location_name}, ${v.city}`], ['Occurred', when(v.occurred_at)],
      ['Officer', v.officer || 'Not assigned'], ['Notes', v.notes || 'None'],
      v.challan_no && ['Challan', el('span', {}, v.challan_no, ' ', badge(v.challan_status))]
    ]),
    el('div', { class: 'block' }, el('h3', {}, 'Evidence'), v.evidence.length
      ? el('ul', { class: 'evidence' }, v.evidence.map(e => el('li', {},
        el('strong', {}, words(e.evidence_type)), ' ', el('span', { class: `badge ${e.verified ? 'green' : 'amber'}` }, e.verified ? 'Verified' : 'Not verified'),
        el('span', { class: 'mono' }, e.storage_uri), el('span', { class: 'cell-sub' }, `Captured ${day(e.captured_at)}`))))
      : el('p', { class: 'muted' }, 'No evidence attached.')),
    actions
  ], { drawer: true });
}

export default async function violations({ user, argument, refresh }) {
  const rows = await api('/violations');
  const canRecord = user.role !== 'analyst';
  return {
    title: 'Violations', subtitle: 'Select a row to see evidence and details',
    actions: canRecord ? el('button', { class: 'btn', onclick: () => recordViolation(user, refresh).catch(e => toast(e.message, true)) }, icon('plus'), 'Record violation') : null,
    body: listView({
      rows, initial: argument, empty: 'No violations recorded yet.',
      onRow: row => showViolation(row, user, refresh).catch(e => toast(e.message, true)),
      search: r => [r.violation_id, r.registration_no, r.driver, r.violation_name, r.location_name, r.officer, r.challan_no].join(' '),
      filters: [{ id: 'ALL', label: 'All', test: () => true }, ...STATUSES.map(s => ({ id: s, label: words(s), test: r => r.status === s }))],
      columns: [
        { label: 'Vehicle', cell: r => el('button', { class: 'plate-button', 'aria-label': `Open violation ${r.violation_id}` }, plate(r.registration_no)) },
        { label: 'Violation', cell: r => twoLine(severity(r.severity, r.violation_name), `#${r.violation_id}`) },
        { label: 'Driver', cell: r => r.driver || '—' },
        { label: 'Location', cell: r => twoLine(r.location_name, r.officer || 'No officer') },
        { label: 'When', cell: r => when(r.occurred_at), nowrap: true },
        { label: 'Status', cell: r => badge(r.status) },
        { label: 'Challan', cell: r => r.challan_no ? el('span', { class: 'mono' }, r.challan_no) : '—', nowrap: true }
      ]
    })
  };
}
