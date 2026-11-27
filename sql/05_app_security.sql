-- Application security objects. Applied by "npm run setup" after 01 and 02; safe to run again.
USE tvms;

CREATE TABLE IF NOT EXISTS app_users (
  user_id INT PRIMARY KEY AUTO_INCREMENT,
  username VARCHAR(40) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','officer','analyst') NOT NULL,
  officer_id BIGINT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_user_officer FOREIGN KEY(officer_id) REFERENCES officers(officer_id)
) ENGINE=InnoDB;

-- Only the SHA-256 of each session token is stored.
CREATE TABLE IF NOT EXISTS app_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  csrf_token VARCHAR(64) NOT NULL,
  stage ENUM('MFA','PASSWORD','ENROLL','FULL') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  ip VARCHAR(64),
  user_agent VARCHAR(200),
  CONSTRAINT fk_session_user FOREIGN KEY(user_id) REFERENCES app_users(user_id) ON DELETE CASCADE,
  INDEX idx_session_user(user_id)
) ENGINE=InnoDB;

-- The audit log is append-only.
DROP TRIGGER IF EXISTS trg_audit_no_update;
DROP TRIGGER IF EXISTS trg_audit_no_delete;
DELIMITER //
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_log
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Audit log entries cannot be changed';
END//
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_log
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Audit log entries cannot be deleted';
END//
DELIMITER ;
