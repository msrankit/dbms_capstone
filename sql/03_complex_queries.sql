
USE tvms;
-- Q1. Top violation categories by count and total fines
SELECT vt.violation_name,COUNT(*) total_cases,COALESCE(SUM(c.fine_amount),0) total_fines
FROM violations v JOIN violation_types vt USING(violation_type_id)
LEFT JOIN challans c USING(violation_id)
GROUP BY vt.violation_name ORDER BY total_cases DESC;

-- Q2. Outstanding challans with driver and vehicle
SELECT * FROM v_pending_fines ORDER BY outstanding DESC;

-- Q3. Drivers with more than one confirmed violation (HAVING)
SELECT d.driver_id,d.full_name,COUNT(*) confirmed_cases
FROM drivers d JOIN violations v USING(driver_id)
WHERE v.status='CONFIRMED'
GROUP BY d.driver_id,d.full_name HAVING COUNT(*)>1;

-- Q4. Monthly trend
SELECT DATE_FORMAT(occurred_at,'%Y-%m') month,COUNT(*) violations
FROM violations GROUP BY DATE_FORMAT(occurred_at,'%Y-%m') ORDER BY month;

-- Q5. Officers who recorded above-average number of violations (subquery)
SELECT * FROM v_officer_workload
WHERE cases_recorded > (SELECT AVG(case_count) FROM
 (SELECT COUNT(*) case_count FROM violations GROUP BY officer_id) x);

-- Q6. Vehicles with no recorded violations (NOT EXISTS)
SELECT vh.registration_no FROM vehicles vh
WHERE NOT EXISTS (SELECT 1 FROM violations v WHERE v.vehicle_id=vh.vehicle_id);

-- Q7. Violation and evidence listing (outer join)
SELECT v.violation_id,vt.violation_name,e.evidence_type,e.verified
FROM violations v JOIN violation_types vt USING(violation_type_id)
LEFT JOIN evidence e USING(violation_id) ORDER BY v.violation_id;

-- Q8. Rank drivers by total recorded violations (window function)
SELECT d.full_name,COUNT(v.violation_id) cases,
 DENSE_RANK() OVER(ORDER BY COUNT(v.violation_id) DESC) driver_rank
FROM drivers d LEFT JOIN violations v USING(driver_id)
GROUP BY d.driver_id,d.full_name;

-- Q9. Revenue collected by payment method
SELECT payment_method,SUM(amount) collected
FROM payments WHERE payment_status='SUCCESS' GROUP BY payment_method;

-- Q10. Correlated subquery: above-average fine amount by category
SELECT vt.violation_name, c.fine_amount
FROM challans c JOIN violations v USING(violation_id)
JOIN violation_types vt USING(violation_type_id)
WHERE c.fine_amount > (SELECT AVG(c2.fine_amount)
 FROM challans c2 JOIN violations v2 USING(violation_id)
 WHERE v2.violation_type_id=v.violation_type_id);

-- Q11. UNION: drivers and officers contact directory (synthetic demo)
SELECT full_name,'DRIVER' person_type FROM drivers
UNION ALL SELECT full_name,'OFFICER' FROM officers;

-- Q12. Function use
SELECT challan_no,fn_outstanding(challan_id) outstanding_balance FROM challans;
