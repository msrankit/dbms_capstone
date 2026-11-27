import { api } from '../api.js';
import { el, icon, inr, day, when, words, badge, plate, twoLine, details, field, form, openDialog, listView, toast, sized, $ } from '../ui.js';

const open = c => !['PAID', 'WAIVED'].includes(c.challan_status);
const overdue = c => c.challan_status === 'OVERDUE' || !!c.past_due;
const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

const summary = c => details([
  ['Challan', c.challan_no], ['Vehicle', c.registration_no], ['Driver', c.driver || 'Not identified'], ['Violation', c.violation_name],
  ['Location', c.location_name], ['Issued', when(c.issued_at)], ['Due date', day(c.due_date)], ['Fine', inr(c.fine_amount)],
  ['Paid', inr(c.amount_paid)], ['Balance', inr(c.outstanding)], ['Status', words(c.challan_status)]
]);

function print(challan) {
  $('.print-only')?.remove();
  const sheet = el('div', { class: 'print-only' }, el('h1', {}, 'Traffic challan'), el('p', {}, `Printed on ${day(new Date().toLocaleDateString('en-CA'))}`), el('br'), summary(challan));
  document.body.append(sheet);
  addEventListener('afterprint', () => sheet.remove(), { once: true });
  window.print();
}

function showChallan(c, user, refresh) {
  const requestId = randomHex(); // the same id is re-sent if the button is pressed twice
  const payment = user.role === 'admin' && open(c) ? el('div', { class: 'block' }, el('h3', {}, 'Record a payment'),
    form([
      field('Amount (₹)', el('input', { name: 'amount', type: 'number', inputmode: 'decimal', step: '0.01', min: '0.01', max: c.outstanding, value: c.outstanding, required: true })),
      el('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Payment method' }, ['UPI', 'CARD', 'NET_BANKING', 'CASH'].map((m, i) =>
        el('label', {}, el('input', { type: 'radio', name: 'payment_method', value: m, checked: i === 0 }), words(m))))
    ], 'Record payment', async values => {
      const result = await api('/payments', 'POST', { challan_id: c.challan_id, request_id: requestId, ...values });
      close();
      toast(`Payment recorded. Reference ${result.transaction_ref.slice(0, 16)}…`);
      refresh();
    }),
    el('p', { class: 'muted' }, 'This records money already received. It does not charge a card or UPI account.')) : null;

  const close = openDialog(c.challan_no, [
    el('div', { class: 'actions' }, plate(c.registration_no, true), badge(c.challan_status)),
    el('div', { class: 'progress', role: 'img', 'aria-label': `${inr(c.amount_paid)} of ${inr(c.fine_amount)} paid` },
      sized('span', {}, 'width', c.fine_amount ? c.amount_paid / c.fine_amount * 100 : 100)),
    summary(c),
    el('div', { class: 'actions' }, el('button', { class: 'btn secondary', onclick: () => print(c) }, icon('print'), 'Print challan')),
    payment
  ], { drawer: true });
}

export default async function challans({ user, argument, refresh }) {
  const rows = await api('/challans');
  const markOverdue = () => {
    const close = openDialog('Mark overdue challans', form(
      [el('p', {}, 'Every unpaid or partly paid challan past its due date will be marked overdue.')], 'Mark overdue', async () => {
        const result = await api('/challans/mark-overdue', 'POST', {});
        close();
        toast(`${result.updated} marked overdue`);
        refresh();
      }));
  };
  return {
    title: 'Challans', subtitle: 'Select a row to print or record a payment',
    actions: user.role === 'admin' ? el('button', { class: 'btn secondary', onclick: markOverdue }, 'Mark overdue') : null,
    body: listView({
      rows, initial: argument, empty: 'No challans yet. Confirm a violation, then issue a challan from it.',
      onRow: row => showChallan(row, user, refresh),
      search: r => [r.challan_no, r.registration_no, r.driver, r.violation_name].join(' '),
      filters: [
        { id: 'all', label: 'All', test: () => true }, { id: 'open', label: 'Open', test: open },
        { id: 'overdue', label: 'Past due', test: overdue }, { id: 'paid', label: 'Paid', test: c => c.challan_status === 'PAID' }
      ],
      columns: [
        { label: 'Challan', nowrap: true, cell: r => twoLine(el('button', { class: 'link-btn mono' }, r.challan_no), r.violation_name) },
        { label: 'Vehicle', cell: r => plate(r.registration_no) },
        { label: 'Driver', cell: r => r.driver || '—' },
        { label: 'Fine', right: true, cell: r => inr(r.fine_amount) },
        { label: 'Balance', right: true, cell: r => inr(r.outstanding) },
        { label: 'Paid', cell: r => el('div', { class: 'progress mini-progress', role: 'img', 'aria-label': `${inr(r.amount_paid)} paid` }, sized('span', {}, 'width', r.fine_amount ? r.amount_paid / r.fine_amount * 100 : 100)) },
        { label: 'Due date', nowrap: true, cell: r => twoLine(day(r.due_date), overdue(r) ? 'Past due' : '') },
        { label: 'Status', cell: r => badge(r.challan_status) }
      ]
    })
  };
}
