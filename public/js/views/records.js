import { api } from '../api.js';
import { el, inr, when, day, words, badge, plate, table, listView, exportButton } from '../ui.js';

export async function payments() {
  const rows = await api('/payments');
  return {
    title: 'Payments', subtitle: 'Money received against challans', actions: exportButton('payments', rows),
    body: listView({
      rows, empty: 'No payments recorded yet.',
      search: r => [r.transaction_ref, r.challan_no, r.payment_method].join(' '),
      filters: [{ id: 'all', label: 'All', test: () => true }, ...['UPI', 'CARD', 'NET_BANKING', 'CASH'].map(m => ({ id: m, label: words(m), test: r => r.payment_method === m }))],
      columns: [
        { label: 'Reference', cell: r => el('span', { class: 'mono' }, r.transaction_ref) },
        { label: 'Challan', nowrap: true, cell: r => el('span', { class: 'mono' }, r.challan_no) },
        { label: 'Amount', right: true, cell: r => inr(r.amount) },
        { label: 'Method', cell: r => words(r.payment_method) },
        { label: 'Date', nowrap: true, cell: r => when(r.payment_date) },
        { label: 'Status', cell: r => badge(r.payment_status) }
      ]
    })
  };
}

export async function reports() {
  const d = await api('/reports');
  const section = (title, name, rows, columns) => el('section', { class: 'panel' },
    el('div', { class: 'panel-head' }, el('h2', {}, title), exportButton(name, rows)), table(columns, rows));
  return {
    title: 'Reports', subtitle: 'Download any table as a spreadsheet',
    body: el('div', { class: 'stack' },
      section('Pending fines', 'pending-fines', d.pending, [
        { label: 'Challan', nowrap: true, cell: r => el('span', { class: 'mono' }, r.challan_no) },
        { label: 'Driver', cell: r => r.full_name || '—' }, { label: 'Vehicle', cell: r => plate(r.registration_no) },
        { label: 'Due date', nowrap: true, cell: r => day(r.due_date) },
        { label: 'Outstanding', right: true, cell: r => inr(r.outstanding) }, { label: 'Status', cell: r => badge(r.challan_status) }]),
      el('div', { class: 'cols' },
        section('Revenue by method', 'revenue', d.revenue, [
          { label: 'Method', cell: r => words(r.payment_method) }, { label: 'Payments', right: true, cell: r => r.txns },
          { label: 'Collected', right: true, cell: r => inr(r.collected) }]),
        section('Officer workload', 'officer-workload', d.officers, [
          { label: 'Officer', cell: r => [r.full_name, el('span', { class: 'cell-sub' }, `${r.badge_no}, ${r.station_name}`)] },
          { label: 'Cases', right: true, cell: r => r.cases_recorded }])),
      section('Driver ranking', 'driver-ranking', d.drivers, [
        { label: 'Rank', right: true, cell: r => r.driver_rank }, { label: 'Driver', cell: r => r.full_name },
        { label: 'Licence number', cell: r => el('span', { class: 'mono' }, r.licence_no) },
        { label: 'Licence', cell: r => badge(r.licence_status) }, { label: 'Violations', right: true, cell: r => r.cases }]))
  };
}

export async function audit() {
  const rows = await api('/audit');
  return {
    title: 'Audit log', subtitle: 'The latest 500 entries. Entries cannot be edited or deleted.', actions: exportButton('audit-log', rows),
    body: listView({
      rows, empty: 'Nothing logged yet.',
      search: r => [r.table_name, r.action_name, r.record_id, r.db_user, r.details].join(' '),
      filters: [{ id: 'all', label: 'All', test: () => true }, { id: 'auth', label: 'Sign-in and accounts', test: r => r.table_name === 'auth' },
        { id: 'data', label: 'Record changes', test: r => r.table_name !== 'auth' }],
      columns: [
        { label: 'When', nowrap: true, cell: r => when(r.action_at) }, { label: 'Who', cell: r => r.db_user },
        { label: 'Area', cell: r => words(r.table_name.toUpperCase()) }, { label: 'Action', cell: r => words(r.action_name) },
        { label: 'Record', right: true, cell: r => r.record_id ?? '—' }, { label: 'Details', cell: r => r.details }]
    })
  };
}
