import { api } from '../api.js';
import { el, inr, when, words, monthName, badge, severity, plate, table, tooltip, sized } from '../ui.js';

const count = (value, label, href, alert) => el('a', { class: `count${alert ? ' alert' : ''}`, href }, el('b', {}, value), el('span', {}, label));

function typeChart(items) {
  const max = Math.max(1, ...items.map(i => i.total_violations));
  return el('div', { class: 'bars' }, items.map(item => tooltip(el('div', { class: 'bar-row' },
    el('span', { class: 'bar-label' }, severity(item.severity, item.violation_name)),
    el('span', { class: 'bar-track' }, sized('span', { class: 'bar-fill' }, 'width', item.total_violations / max * 88),
      el('span', { class: 'bar-value num' }, item.total_violations))),
  `${item.violation_name}\n${item.total_violations} violations\nFines issued ${inr(item.fines_issued)}`)));
}

function monthChart(items) {
  const max = Math.max(1, ...items.map(i => i.violations));
  return [
    el('div', { class: 'columns' }, items.map(i => tooltip(el('div', { class: 'column' },
      el('b', { class: 'num' }, i.violations), sized('i', {}, 'height', i.violations / max * 82)),
    `${monthName(i.month)}\n${i.violations} violations`))),
    el('div', { class: 'column-labels' }, items.map(i => el('span', {}, monthName(i.month))))
  ];
}

export default async function dashboard() {
  const d = await api('/dashboard');
  const k = d.kpi;
  const rate = k.billed ? Math.min(100, k.collected / k.billed * 100) : 0;
  const totals = Object.fromEntries(d.byStatus.map(s => [s.status, s.total]));
  const spots = Math.max(1, ...d.hotspots.map(s => s.total));
  const panel = (title, ...content) => el('section', { class: 'panel' }, el('div', { class: 'panel-head' }, el('h2', {}, title)), ...content);

  return {
    title: 'Overview', subtitle: 'Enforcement and fine collection at a glance',
    body: el('div', { class: 'stack' },
      el('div', { class: 'hero' },
        el('section', { class: 'collection' },
          el('div', {}, el('p', { class: 'sub' }, 'Outstanding fines'), el('div', { class: 'big num' }, inr(k.outstanding))),
          el('div', {},
            el('div', { class: 'meter', role: 'img', 'aria-label': `${Math.round(rate)} percent of billed fines collected` }, sized('span', {}, 'width', rate)),
            el('div', { class: 'meter-legend' }, el('span', {}, `${inr(k.collected)} collected (${Math.round(rate)}%)`), el('span', {}, `${inr(k.billed)} billed`)))),
        el('div', { class: 'counts' },
          count(k.violations, 'Violations', '#/violations'),
          count(k.awaiting_review, 'Awaiting review', '#/violations'),
          count(k.challans, 'Challans issued', '#/challans'),
          count(k.overdue, 'Past due date', '#/challans/overdue', k.overdue > 0))),
      panel('Case progress', el('div', { class: 'pipeline' }, ['RECORDED', 'UNDER_REVIEW', 'CONFIRMED', 'DISMISSED'].map(status =>
        el('a', { href: `#/violations/${status}`, 'data-status': status }, el('b', { class: 'num' }, totals[status] || 0), words(status))))),
      el('div', { class: 'cols' },
        panel('Violations by type', d.byType.length ? typeChart(d.byType) : el('p', { class: 'empty' }, 'No violations yet.')),
        el('div', { class: 'stack' },
          panel('Monthly trend', d.monthly.length ? monthChart(d.monthly) : el('p', { class: 'empty' }, 'No violations yet.')),
          panel('Busiest locations', el('div', { class: 'bars' }, d.hotspots.map(s => tooltip(el('div', { class: 'bar-row' },
            el('span', { class: 'bar-label' }, s.location_name),
            el('span', { class: 'bar-track' }, sized('span', { class: 'bar-fill' }, 'width', s.total / spots * 85), el('span', { class: 'bar-value num' }, s.total))),
          `${s.location_name}, ${s.city}\n${s.total} violations`)))))),
      panel('Latest violations', table([
        { label: 'Vehicle', cell: r => plate(r.registration_no) },
        { label: 'Violation', cell: r => severity(r.severity, r.violation_name) },
        { label: 'Location', cell: r => r.location_name },
        { label: 'When', cell: r => when(r.occurred_at), nowrap: true },
        { label: 'Status', cell: r => badge(r.status) }
      ], d.recent, { onRow: () => { location.hash = '#/violations'; } })))
  };
}
