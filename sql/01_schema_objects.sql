
-- Traffic Violation Management System (TVMS)
-- Target DBMS: MySQL 8.0+
CREATE DATABASE IF NOT EXISTS tvms;
USE tvms;

DROP VIEW IF EXISTS v_pending_fines, v_violation_summary, v_officer_workload;
DROP TABLE IF EXISTS audit_log, payments, evidence, challans, violations, violation_types,
                     officers, vehicles, drivers, locations;

CREATE TABLE drivers (
  driver_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  licence_no VARCHAR(24) NOT NULL UNIQUE,
  full_name VARCHAR(100) NOT NULL,
  phone VARCHAR(15),
  email VARCHAR(120),
  address VARCHAR(255),
  licence_status ENUM('VALID','SUSPENDED','EXPIRED') NOT NULL DEFAULT 'VALID',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE vehicles (
  vehicle_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  registration_no VARCHAR(20) NOT NULL UNIQUE,
  vehicle_type ENUM('TWO_WHEELER','CAR','BUS','TRUCK','OTHER') NOT NULL,
  make_model VARCHAR(80),
  colour VARCHAR(30),
  owner_driver_id BIGINT NOT NULL,
  insurance_valid_till DATE,
  puc_valid_till DATE,
  CONSTRAINT fk_vehicle_owner FOREIGN KEY(owner_driver_id) REFERENCES drivers(driver_id)
) ENGINE=InnoDB;

CREATE TABLE officers (
  officer_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  badge_no VARCHAR(20) NOT NULL UNIQUE,
  full_name VARCHAR(100) NOT NULL,
  rank_title VARCHAR(60),
  station_name VARCHAR(100) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE locations (
  location_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  location_name VARCHAR(120) NOT NULL,
  area VARCHAR(80),
  city VARCHAR(80) NOT NULL,
  state_name VARCHAR(80) NOT NULL,
  latitude DECIMAL(9,6),
  longitude DECIMAL(9,6),
  UNIQUE(location_name, city)
) ENGINE=InnoDB;

CREATE TABLE violation_types (
  violation_type_id INT PRIMARY KEY AUTO_INCREMENT,
  code VARCHAR(20) NOT NULL UNIQUE,
  violation_name VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(255),
  base_fine DECIMAL(10,2) NOT NULL CHECK(base_fine >= 0),
  severity ENUM('LOW','MEDIUM','HIGH','CRITICAL') NOT NULL
) ENGINE=InnoDB;

CREATE TABLE violations (
  violation_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  vehicle_id BIGINT NOT NULL,
  driver_id BIGINT,
  violation_type_id INT NOT NULL,
  officer_id BIGINT,
  location_id BIGINT NOT NULL,
  occurred_at DATETIME NOT NULL,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  notes VARCHAR(500),
  status ENUM('RECORDED','UNDER_REVIEW','CONFIRMED','DISMISSED') NOT NULL DEFAULT 'RECORDED',
  CONSTRAINT fk_v_vehicle FOREIGN KEY(vehicle_id) REFERENCES vehicles(vehicle_id),
  CONSTRAINT fk_v_driver FOREIGN KEY(driver_id) REFERENCES drivers(driver_id),
  CONSTRAINT fk_v_type FOREIGN KEY(violation_type_id) REFERENCES violation_types(violation_type_id),
  CONSTRAINT fk_v_officer FOREIGN KEY(officer_id) REFERENCES officers(officer_id),
  CONSTRAINT fk_v_location FOREIGN KEY(location_id) REFERENCES locations(location_id),
  INDEX idx_violation_date(occurred_at),
  INDEX idx_violation_status(status),
  INDEX idx_violation_vehicle(vehicle_id)
) ENGINE=InnoDB;

CREATE TABLE challans (
  challan_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  violation_id BIGINT NOT NULL UNIQUE,
  challan_no VARCHAR(30) NOT NULL UNIQUE,
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  due_date DATE NOT NULL,
  fine_amount DECIMAL(10,2) NOT NULL CHECK(fine_amount >= 0),
  amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK(amount_paid >= 0),
  challan_status ENUM('UNPAID','PARTIAL','PAID','WAIVED','OVERDUE') NOT NULL DEFAULT 'UNPAID',
  CONSTRAINT fk_challan_violation FOREIGN KEY(violation_id) REFERENCES violations(violation_id),
  CHECK(amount_paid <= fine_amount),
  INDEX idx_challan_status(challan_status),
  INDEX idx_challan_due(due_date)
) ENGINE=InnoDB;

CREATE TABLE evidence (
  evidence_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  violation_id BIGINT NOT NULL,
  evidence_type ENUM('PHOTO','VIDEO','RADAR','WITNESS','OTHER') NOT NULL,
  storage_uri VARCHAR(500) NOT NULL,
  captured_at DATETIME,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT fk_evidence_violation FOREIGN KEY(violation_id) REFERENCES violations(violation_id),
  INDEX idx_evidence_violation(violation_id)
) ENGINE=InnoDB;

CREATE TABLE payments (
  payment_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  challan_id BIGINT NOT NULL,
  transaction_ref VARCHAR(60) NOT NULL UNIQUE,
  payment_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  amount DECIMAL(10,2) NOT NULL CHECK(amount > 0),
  payment_method ENUM('UPI','CARD','NET_BANKING','CASH') NOT NULL,
  payment_status ENUM('SUCCESS','FAILED','REFUNDED') NOT NULL DEFAULT 'SUCCESS',
  CONSTRAINT fk_payment_challan FOREIGN KEY(challan_id) REFERENCES challans(challan_id),
  INDEX idx_payment_challan(challan_id)
) ENGINE=InnoDB;

CREATE TABLE audit_log (
  audit_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  table_name VARCHAR(60) NOT NULL,
  action_name VARCHAR(20) NOT NULL,
  record_id BIGINT,
  action_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  db_user VARCHAR(120) NOT NULL,
  details VARCHAR(500)
) ENGINE=InnoDB;

DELIMITER //
CREATE TRIGGER trg_challan_insert_audit AFTER INSERT ON challans
FOR EACH ROW
BEGIN
  INSERT INTO audit_log(table_name,action_name,record_id,db_user,details)
  VALUES('challans','INSERT',NEW.challan_id,CURRENT_USER(),
         CONCAT('Created challan ',NEW.challan_no,' amount=',NEW.fine_amount));
END//

CREATE TRIGGER trg_payment_after_insert AFTER INSERT ON payments
FOR EACH ROW
BEGIN
  IF NEW.payment_status='SUCCESS' THEN
    UPDATE challans
      SET amount_paid = amount_paid + NEW.amount,
          challan_status = CASE
            WHEN amount_paid >= fine_amount THEN 'PAID'
            ELSE 'PARTIAL' END
      WHERE challan_id=NEW.challan_id;
  END IF;
  INSERT INTO audit_log(table_name,action_name,record_id,db_user,details)
  VALUES('payments','INSERT',NEW.payment_id,CURRENT_USER(),
         CONCAT('Payment ',NEW.transaction_ref,' amount=',NEW.amount));
END//

CREATE PROCEDURE sp_issue_challan(IN p_violation_id BIGINT, IN p_due_date DATE)
BEGIN
  DECLARE v_fine DECIMAL(10,2);
  DECLARE v_status VARCHAR(20);
  SELECT vt.base_fine, v.status INTO v_fine,v_status
  FROM violations v JOIN violation_types vt ON vt.violation_type_id=v.violation_type_id
  WHERE v.violation_id=p_violation_id;
  IF v_status='DISMISSED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Cannot issue challan for dismissed violation';
  END IF;
  INSERT INTO challans(violation_id,challan_no,due_date,fine_amount)
  VALUES(p_violation_id,CONCAT('TV-',DATE_FORMAT(CURDATE(),'%Y%m%d'),'-',p_violation_id),
         p_due_date,v_fine);
END//

CREATE FUNCTION fn_outstanding(p_challan_id BIGINT)
RETURNS DECIMAL(10,2) DETERMINISTIC READS SQL DATA
BEGIN
  DECLARE v_balance DECIMAL(10,2);
  SELECT fine_amount-amount_paid INTO v_balance FROM challans WHERE challan_id=p_challan_id;
  RETURN COALESCE(v_balance,0);
END//
DELIMITER ;

CREATE VIEW v_pending_fines AS
SELECT c.challan_id,c.challan_no,d.full_name,vh.registration_no,
       c.fine_amount,c.amount_paid,(c.fine_amount-c.amount_paid) AS outstanding,
       c.due_date,c.challan_status
FROM challans c JOIN violations v ON v.violation_id=c.violation_id
JOIN vehicles vh ON vh.vehicle_id=v.vehicle_id
LEFT JOIN drivers d ON d.driver_id=v.driver_id
WHERE c.challan_status IN ('UNPAID','PARTIAL','OVERDUE');

CREATE VIEW v_violation_summary AS
SELECT vt.violation_name,vt.severity,COUNT(*) AS total_violations,
       SUM(c.fine_amount) AS fines_issued
FROM violations v JOIN violation_types vt ON vt.violation_type_id=v.violation_type_id
LEFT JOIN challans c ON c.violation_id=v.violation_id
GROUP BY vt.violation_type_id,vt.violation_name,vt.severity;

CREATE VIEW v_officer_workload AS
SELECT o.officer_id,o.badge_no,o.full_name,o.station_name,COUNT(v.violation_id) AS cases_recorded
FROM officers o LEFT JOIN violations v ON v.officer_id=o.officer_id
GROUP BY o.officer_id,o.badge_no,o.full_name,o.station_name;

-- Sample RBAC: execute as database administrator.
CREATE ROLE IF NOT EXISTS 'tvms_admin','tvms_officer','tvms_analyst';
GRANT ALL PRIVILEGES ON tvms.* TO 'tvms_admin';
GRANT SELECT ON tvms.vehicles TO 'tvms_officer';
GRANT SELECT ON tvms.drivers TO 'tvms_officer';
GRANT SELECT,INSERT ON tvms.violations TO 'tvms_officer';
GRANT SELECT ON tvms.violation_types TO 'tvms_officer';
GRANT SELECT ON tvms.v_violation_summary TO 'tvms_analyst';
GRANT SELECT ON tvms.v_pending_fines TO 'tvms_analyst';
GRANT SELECT ON tvms.v_officer_workload TO 'tvms_analyst';
