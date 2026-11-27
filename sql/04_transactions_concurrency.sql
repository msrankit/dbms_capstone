
-- TRANSACTION DEMO (Session A)
USE tvms;
START TRANSACTION;
SELECT * FROM challans WHERE challan_id=4 FOR UPDATE;
UPDATE challans SET amount_paid=amount_paid+100 WHERE challan_id=4;
-- Do not COMMIT yet. Switch to Session B and run the competing update below.
-- Then return here:
COMMIT;

-- SESSION B: run while Session A holds the row lock.
USE tvms;
SET SESSION innodb_lock_wait_timeout=15;
START TRANSACTION;
UPDATE challans SET amount_paid=amount_paid+100 WHERE challan_id=4;
-- This statement waits until Session A commits; then inspect the row.
COMMIT;
SELECT challan_id,amount_paid,fine_amount FROM challans WHERE challan_id=4;

-- Demonstrate rollback (safe test)
START TRANSACTION;
UPDATE challans SET amount_paid=amount_paid+999 WHERE challan_id=4;
ROLLBACK;
SELECT challan_id,amount_paid FROM challans WHERE challan_id=4;
