// Small DOM toolkit. Text is only ever added as text nodes, so data can never run as HTML.
export const $ = (selector, root = document) => root.querySelector(selector);

function build(element, props, children) {
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else element.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) element.append(child instanceof Node ? child : String(child));
  }
  return element;
}
export const el = (tag, props = {}, ...children) => build(document.createElement(tag), props, children);
const svgEl = (tag, props = {}, ...children) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children);
export { svgEl };

const PATHS = {
  overview: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z',
  violation: 'M12 3 22 20H2zM12 10v4M12 17v.5',
  challan: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  payment: 'M3 6h18v12H3zM3 10h18M7 15h4',
  report: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  audit: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.500 6.5 0 0 0 0 13zM15.500 15.500 21 21',
  security: 'M12 3 20 6v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  theme: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z'
};
export const icon = name => svgEl('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: PATHS[name] }));

export const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const day = value => {
  if (!value) return '—';
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
export const when = value => value ? `${day(value)}, ${String(value).slice(11, 16)}` : '—';
export const monthName = value => `${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;
export const words = value => {
  const special = { NET_BANKING: 'Net banking', UPI: 'UPI', PARTIAL: 'Partly paid' };
  const text = String(value ?? '');
  return special[text] || (text.charAt(0) + text.slice(1).toLowerCase()).replaceAll('_', ' ');
};
export const pad = n => String(n).padStart(2, '0');
export const localDate = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const TONES = {
  RECORDED: '', UNDER_REVIEW: 'amber', CONFIRMED: 'blue', DISMISSED: '', UNPAID: 'amber', PARTIAL: 'blue', PAID: 'green',
  OVERDUE: 'red', WAIVED: '', SUCCESS: 'green', FAILED: 'red', REFUNDED: 'amber', VALID: 'green', SUSPENDED: 'red', EXPIRED: 'amber'
};
export const badge = status => el('span', { class: `badge ${TONES[status] || ''}` }, words(status));
export const severity = (level, label) => el('span', { class: 'severity', title: `${words(level)} severity` },
  el('span', { class: `sign ${String(level).toLowerCase()}`, 'aria-hidden': 'true' }), label ?? words(level));
export const plate = (registration, large) => {
  const parts = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{4})$/.exec(registration || '');
  return el('span', { class: `plate${large ? ' large' : ''}` }, el('i', { 'aria-hidden': 'true' }, 'IND'),
    el('b', {}, parts ? parts.slice(1).join(' ') : registration));
};
export const twoLine = (main, sub) => [main, el('span', { class: 'cell-sub' }, sub)];
export const details = pairs => el('dl', { class: 'details' }, pairs.filter(Boolean).map(([k, v]) => [el('dt', {}, k), el('dd', {}, v ?? '—')]));
export const field = (label, control, hint) => el('label', { class: 'field' }, label, control, hint ? el('small', {}, hint) : null);
export const select = (name, options, props = {}) => el('select', { name, ...props },
  options.map(([value, label, selected]) => el('option', { value, selected }, label)));

export function toast(message, isError) {
  const node = el('div', { class: `toast${isError ? ' error' : ''}` }, message);
  $('#toasts').append(node);
  setTimeout(() => node.remove(), isError ? 6000 : 4000);
}

/** A form that shows errors inline and blocks double submission. */
export function form(children, submitLabel, onSubmit, extra) {
  const error = el('div', { class: 'form-error', role: 'alert' });
  const button = el('button', { class: 'btn', type: 'submit' }, submitLabel);
  const node = el('form', { class: 'form', novalidate: false }, children, error, el('div', { class: 'actions' }, button, extra));
  node.addEventListener('submit', async event => {
    event.preventDefault();
    error.textContent = '';
    button.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(node)), node); }
    catch (e) { error.textContent = e.message; }
    finally { button.disabled = false; }
  });
  return node;
}

export function openDialog(title, content, { drawer = false } = {}) {
  const dialog = el('dialog', { class: drawer ? 'drawer' : null, 'aria-label': title });
  const close = () => dialog.close();
  dialog.append(
    el('div', { class: 'dialog-head' }, el('h2', {}, title), el('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('close'))),
    el('div', { class: 'dialog-body' }, content));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return close;
}
export const closeDialogs = () => document.querySelectorAll('dialog').forEach(d => { d.close(); d.remove(); });

export function table(columns, rows, { onRow, empty = 'Nothing to show yet.' } = {}) {
  if (!rows.length) return el('div', { class: 'empty' }, empty);
  return el('div', { class: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {}, columns.map(c => el('th', { class: c.right ? 'right' : null, scope: 'col' }, c.label)))),
    el('tbody', {}, rows.map(row => el('tr', { class: onRow ? 'clickable' : null, onclick: onRow ? () => onRow(row) : null },
      columns.map(c => el('td', { 'data-label': c.label, class: [c.right && 'right num', c.nowrap && 'nowrap'].filter(Boolean).join(' ') || null }, el('div', {}, c.cell(row)))))))));
}

/** Search box + filter chips around a table. */
export function listView({ rows, columns, search, filters, initial, onRow, empty }) {
  let term = '', active = filters?.some(f => f.id === initial) ? initial : filters?.[0]?.id;
  const body = el('div');
  const draw = () => {
    const test = filters?.find(f => f.id === active)?.test || (() => true);
    const shown = rows.filter(r => test(r) && (!term || search(r).toLowerCase().includes(term)));
    body.replaceChildren(table(columns, shown, { onRow, empty: rows.length ? 'No records match. Clear the search or pick another filter.' : empty }),
      shown.length ? el('p', { class: 'table-foot' }, `Showing ${shown.length} of ${rows.length}`) : '');
    chips.forEach(chip => chip.setAttribute('aria-pressed', chip.dataset.id === active));
  };
  const chips = (filters || []).map(f => el('button', { class: 'chip', type: 'button', 'data-id': f.id, onclick: () => { active = f.id; draw(); } },
    `${f.label} (${rows.filter(f.test).length})`));
  const box = el('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search', oninput: e => { term = e.target.value.trim().toLowerCase(); draw(); } });
  draw();
  return el('div', { class: 'panel' }, el('div', { class: 'toolbar' }, box, el('div', { class: 'chips' }, chips)), body);
}

/** Downloads rows as CSV. Cells that a spreadsheet would treat as formulas are neutralised. */
export function downloadCsv(name, rows) {
  if (!rows.length) return toast('Nothing to export', true);
  const cell = v => {
    let text = String(v ?? '');
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const keys = Object.keys(rows[0]);
  const csv = [keys.map(cell).join(','), ...rows.map(r => keys.map(k => cell(r[k])).join(','))].join('\r\n');
  const link = el('a', { href: URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv' })), download: `${name}-${localDate()}.csv` });
  link.click();
  URL.revokeObjectURL(link.href);
}
export const exportButton = (name, rows) => el('button', { class: 'btn secondary small', onclick: () => downloadCsv(name, rows) }, icon('download'), 'Export CSV');

/** Hover and keyboard-focus tooltip for chart marks. */
export function tooltip(node, text) {
  const tip = $('#tip');
  const show = (x, y) => {
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = `${Math.min(x + 12, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${Math.max(y - tip.offsetHeight - 10, 8)}px`;
  };
  const hide = () => { tip.hidden = true; };
  node.tabIndex = 0;
  node.setAttribute('aria-label', text.replaceAll('\n', ', '));
  node.addEventListener('pointermove', e => show(e.clientX, e.clientY));
  node.addEventListener('focus', () => { const r = node.getBoundingClientRect(); show(r.left + r.width / 2, r.top); });
  node.addEventListener('pointerleave', hide);
  node.addEventListener('blur', hide);
  return node;
}
/** Element whose width or height is set from data (allowed by the strict content security policy). */
export const sized = (tag, props, dimension, percent) => { const node = el(tag, props); node.style[dimension] = `${percent}%`; return node; };
