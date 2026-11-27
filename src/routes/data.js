'use strict';
const router = require('express').Router();
const db = require('../db');
const session = require('../session');
const h = require('../http');
const { HttpError, bad, wrap, body, audit } = h;

const ADMIN = session.role('admin');
const FIELD = session.role('admin', 'officer');
const FINANCE = session.role('admin', 'analyst');
const STATUSES = ['RECORDED', 'UNDER_REVIEW', 'CONFIRMED', 'DISMISSED'];
const METHODS = ['UPI', 'CARD', 'NET_BANKING', 'CASH'];
const rows = async (sql, params) => (await db.query(sql, params))[0];

router.use(session.require('FULL'));

router.get('/dashboard', wrap(async (req, res) => {
  const [kpi] = await rows(`SELECT
    (SELECT COUNT(*) FROM violations) violations,
    (SELECT COUNT(*) FROM violations WHERE status IN ('RECORDED','UNDER_REVIEW')) awaiting_review,
    (SELECT COUNT(*) FROM challans) challans,
    (SELECT COUNT(*) FROM challans WHERE challan_status IN ('UNPAID','PARTIAL','OVERDUE') AND (challan_status='OVERDUE' OR due_date<CURDATE())) overdue,
    (SELECT COALESCE(SUM(fine_amount),0) FROM challans WHERE challan_status<>'WAIVED') billed,
    (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payment_status='SUCCESS') collected,
    (SELECT COALESCE(SUM(outstanding),0) FROM v_pending_fines) outstanding`);
  res.json({
    kpi,
    byType: await rows('SELECT * FROM v_violation_summary ORDER BY total_violations DESC, violation_name'),
    byStatus: await rows('SELECT status, COUNT(*) total FROM violations GROUP BY status'),
    monthly: (await rows(`SELECT DATE_FORMAT(occurred_at,'%Y-%m') month, COUNT(*) violations
      FROM violations GROUP BY month ORDER BY month DESC LIMIT 12`)).reverse(),
    hotspots: await rows(`SELECT l.location_name, l.city, COUNT(*) total FROM violations v
      JOIN locations l ON l.location_id=v.location_id GROUP BY l.location_id, l.location_name, l.city
      ORDER BY total DESC, l.location_name LIMIT 5`),
    recent: await rows(`SELECT v.violation_id, vh.registration_no, vt.violation_name, vt.severity, l.location_name, v.occurred_at, v.status
      FROM violations v JOIN vehicles vh ON vh.vehicle_id=v.vehicle_id
      JOIN violation_types vt ON vt.violation_type_id=v.violation_type_id
      JOIN locations l ON l.location_id=v.location_id ORDER BY v.occurred_at DESC LIMIT 6`)
  });
}));

router.get('/lookups', FIELD, wrap(async (req, res) => res.json({
  vehicles: await rows('SELECT vehicle_id, registration_no, make_model, owner_driver_id FROM vehicles ORDER BY registration_no'),
  drivers: await rows('SELECT driver_id, full_name, licence_no, licence_status FROM drivers ORDER BY full_name'),
  officers: await rows('SELECT officer_id, full_name, badge_no FROM officers WHERE active=1 ORDER BY full_name'),
  locations: await rows('SELECT location_id, location_name, city FROM locations ORDER BY location_name'),
  types: await rows('SELECT violation_type_id, violation_name, base_fine, severity FROM violation_types ORDER BY violation_name')
})));

// ---- Violations ----
const VIOLATION_SELECT = `SELECT v.violation_id, vh.registration_no, vh.vehicle_type, vh.make_model, d.full_name driver,
  d.licence_no, d.licence_status, vt.violation_name, vt.severity, vt.base_fine, l.location_name, l.city, o.full_name officer,
  v.occurred_at, v.status, v.notes, c.challan_id, c.challan_no, c.challan_status
  FROM violations v JOIN vehicles vh ON vh.vehicle_id=v.vehicle_id
  LEFT JOIN drivers d ON d.driver_id=v.driver_id
  JOIN violation_types vt ON vt.violation_type_id=v.violation_type_id
  JOIN locations l ON l.location_id=v.location_id
  LEFT JOIN officers o ON o.officer_id=v.officer_id
  LEFT JOIN challans c ON c.violation_id=v.violation_id`;

router.get('/violations', wrap(async (req, res) =>
  res.json(await rows(`${VIOLATION_SELECT} ORDER BY v.occurred_at DESC, v.violation_id DESC LIMIT 500`))));

router.get('/violations/:id', wrap(async (req, res) => {
  const violationId = h.id(req.params.id);
  const [violation] = await rows(`${VIOLATION_SELECT} WHERE v.violation_id=?`, [violationId]);
  if (!violation) throw new HttpError(404, 'Violation not found');
  const evidence = await rows(
    'SELECT evidence_id, evidence_type, storage_uri, captured_at, verified FROM evidence WHERE violation_id=? ORDER BY evidence_id', [violationId]);
  res.json({ ...violation, evidence });
}));

router.post('/violations', FIELD, wrap(async (req, res) => {
  const b = body(req);
  const isOfficer = req.session.role === 'officer';
  if (isOfficer && !req.session.officer_id) throw bad('Your account is not linked to an officer badge. Ask an administrator.');
  const officer = isOfficer ? req.session.officer_id : h.optionalId(b.officer_id);
  const occurredAt = h.dateTime(b.occurred_at);
  const [check] = await rows('SELECT ? <= NOW() + INTERVAL 5 MINUTE ok', [occurredAt]);
  if (!check.ok) throw bad('The violation time cannot be in the future');
  const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim().slice(0, 500) : null;
  const violationId = await db.transaction(async conn => {
    const [r] = await conn.query(
      `INSERT INTO violations(vehicle_id,driver_id,violation_type_id,officer_id,location_id,occurred_at,notes)
       VALUES(?,?,?,?,?,?,?)`,
      [h.id(b.vehicle_id), h.optionalId(b.driver_id), h.id(b.violation_type_id), officer, h.id(b.location_id), occurredAt, notes]);
    await audit(req, 'violations', 'CREATE', r.insertId, 'violation recorded', conn);
    return r.insertId;
  });
  res.status(201).json({ violation_id: violationId });
}));

async function lockViolation(conn, violationId) {
  const [[v]] = await conn.query('SELECT status FROM violations WHERE violation_id=? FOR UPDATE', [violationId]);
  if (!v) throw new HttpError(404, 'Violation not found');
  const [[challan]] = await conn.query('SELECT challan_id FROM challans WHERE violation_id=?', [violationId]);
  return { ...v, challan };
}

router.patch('/violations/:id/status', ADMIN, wrap(async (req, res) => {
  const violationId = h.id(req.params.id);
  const status = h.oneOf(body(req).status, STATUSES, 'status');
  await db.transaction(async conn => {
    const v = await lockViolation(conn, violationId);
    if (v.challan) throw bad('A challan has been issued, so the status can no longer change');
    await conn.query('UPDATE violations SET status=? WHERE violation_id=?', [status, violationId]);
    await audit(req, 'violations', 'STATUS', violationId, `${v.status} to ${status}`, conn);
  });
  res.json({ ok: true });
}));

// ---- Challans ----
router.get('/challans', wrap(async (req, res) => res.json(await rows(
  `SELECT c.challan_id, c.challan_no, c.issued_at, vh.registration_no, d.full_name driver, vt.violation_name, l.location_name,
     c.fine_amount, c.amount_paid, fn_outstanding(c.challan_id) outstanding, c.due_date, c.challan_status,
     (c.challan_status IN ('UNPAID','PARTIAL','OVERDUE') AND c.due_date<CURDATE()) past_due
   FROM challans c JOIN violations v ON v.violation_id=c.violation_id
   JOIN vehicles vh ON vh.vehicle_id=v.vehicle_id
   JOIN violation_types vt ON vt.violation_type_id=v.violation_type_id
   JOIN locations l ON l.location_id=v.location_id
   LEFT JOIN drivers d ON d.driver_id=v.driver_id
   ORDER BY c.issued_at DESC, c.challan_id DESC LIMIT 500`))));

router.post('/challans', ADMIN, wrap(async (req, res) => {
  const violationId = h.id(body(req).violation_id);
  const due = h.date(body(req).due_date);
  const [check] = await rows('SELECT ? BETWEEN CURDATE() AND CURDATE() + INTERVAL 1 YEAR ok', [due]);
  if (!check.ok) throw bad('Choose a due date between today and one year from now');
  await db.transaction(async conn => {
    const v = await lockViolation(conn, violationId);
    if (v.status !== 'CONFIRMED') throw bad('Only confirmed violations can receive a challan');
    if (v.challan) throw new HttpError(409, 'A challan already exists for this violation');
    await conn.query('CALL sp_issue_challan(?,?)', [violationId, due]);
    await audit(req, 'challans', 'CREATE', violationId, `challan issued, due ${due}`, conn);
  });
  res.status(201).json({ ok: true });
}));

router.post('/challans/mark-overdue', ADMIN, wrap(async (req, res) => {
  const updated = await db.transaction(async conn => {
    const [r] = await conn.query(
      "UPDATE challans SET challan_status='OVERDUE' WHERE due_date<CURDATE() AND challan_status IN ('UNPAID','PARTIAL')");
    await audit(req, 'challans', 'OVERDUE', null, `${r.affectedRows} marked overdue`, conn);
    return r.affectedRows;
  });
  res.json({ updated });
}));

// ---- Payments: row lock + transaction; the database trigger updates the challan ----
router.post('/payments', ADMIN, wrap(async (req, res) => {
  const b = body(req);
  const amount = h.money(b.amount);
  const challanId = h.id(b.challan_id);
  const method = h.oneOf(b.payment_method, METHODS, 'payment method');
  if (!/^[0-9a-f]{32}$/.test(b.request_id || '')) throw bad('Invalid request. Reload the page.');
  const reference = `${method.slice(0, 4)}-${b.request_id}`; // unique, so a double click cannot charge twice
  await db.transaction(async conn => {
    const [[challan]] = await conn.query(
      'SELECT fine_amount, amount_paid, challan_status, due_date<CURDATE() past_due FROM challans WHERE challan_id=? FOR UPDATE', [challanId]);
    if (!challan) throw new HttpError(404, 'Challan not found');
    const [[used]] = await conn.query('SELECT 1 FROM payments WHERE transaction_ref=?', [reference]);
    if (used) throw new HttpError(409, 'This payment was already recorded');
    if (['PAID', 'WAIVED'].includes(challan.challan_status)) throw bad(`This challan is already ${challan.challan_status.toLowerCase()}`);
    if (Math.round(amount * 100) > Math.round(challan.fine_amount * 100) - Math.round(challan.amount_paid * 100)) {
      throw bad('Amount is more than the balance due');
    }
    await conn.query('INSERT INTO payments(challan_id,transaction_ref,amount,payment_method) VALUES(?,?,?,?)',
      [challanId, reference, amount, method]);
    if (challan.past_due) {
      await conn.query("UPDATE challans SET challan_status='OVERDUE' WHERE challan_id=? AND challan_status='PARTIAL'", [challanId]);
    }
    await audit(req, 'payments', 'PAYMENT', challanId, `${method} ${amount} ref ${reference}`, conn);
  });
  res.status(201).json({ transaction_ref: reference });
}));

router.get('/payments', FINANCE, wrap(async (req, res) => res.json(await rows(
  `SELECT p.payment_id, p.transaction_ref, c.challan_no, p.amount, p.payment_method, p.payment_status, p.payment_date
   FROM payments p JOIN challans c ON c.challan_id=p.challan_id ORDER BY p.payment_id DESC LIMIT 500`))));

router.get('/reports', FINANCE, wrap(async (req, res) => res.json({
  pending: await rows('SELECT * FROM v_pending_fines ORDER BY outstanding DESC'),
  revenue: await rows(`SELECT payment_method, COUNT(*) txns, SUM(amount) collected FROM payments
    WHERE payment_status='SUCCESS' GROUP BY payment_method ORDER BY collected DESC`),
  officers: await rows('SELECT * FROM v_officer_workload ORDER BY cases_recorded DESC, full_name'),
  drivers: await rows(`SELECT d.full_name, d.licence_no, d.licence_status, COUNT(v.violation_id) cases,
    DENSE_RANK() OVER(ORDER BY COUNT(v.violation_id) DESC) driver_rank
    FROM drivers d LEFT JOIN violations v ON v.driver_id=d.driver_id
    GROUP BY d.driver_id, d.full_name, d.licence_no, d.licence_status ORDER BY driver_rank, d.full_name`)
})));

router.get('/audit', ADMIN, wrap(async (req, res) =>
  res.json(await rows('SELECT * FROM audit_log ORDER BY audit_id DESC LIMIT 500'))));

module.exports = router;
