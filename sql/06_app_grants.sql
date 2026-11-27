-- Least-privilege rights for the website's database account.
-- "npm run setup" replaces __APP__ with each local account, e.g. 'tvms_app'@'localhost'.
GRANT SELECT ON tvms.drivers TO __APP__;
GRANT SELECT ON tvms.vehicles TO __APP__;
GRANT SELECT ON tvms.officers TO __APP__;
GRANT SELECT ON tvms.locations TO __APP__;
GRANT SELECT ON tvms.violation_types TO __APP__;
GRANT SELECT ON tvms.evidence TO __APP__;
GRANT SELECT ON tvms.v_pending_fines TO __APP__;
GRANT SELECT ON tvms.v_violation_summary TO __APP__;
GRANT SELECT ON tvms.v_officer_workload TO __APP__;
GRANT SELECT, INSERT (vehicle_id, driver_id, violation_type_id, officer_id, location_id, occurred_at, notes), UPDATE (status) ON tvms.violations TO __APP__;
-- No INSERT on challans (only via the procedure) and no way to edit amounts.
GRANT SELECT, UPDATE (challan_status) ON tvms.challans TO __APP__;
GRANT SELECT, INSERT ON tvms.payments TO __APP__;
GRANT SELECT, INSERT ON tvms.audit_log TO __APP__;
-- Users: the website cannot create accounts or change roles.
GRANT SELECT, UPDATE (password_hash, failed_attempts, locked_until, must_change_password, password_changed_at,
  totp_enabled, totp_secret, totp_last_step, recovery_codes, last_login_at) ON tvms.app_users TO __APP__;
GRANT SELECT, INSERT, UPDATE (last_seen), DELETE ON tvms.app_sessions TO __APP__;
GRANT EXECUTE ON PROCEDURE tvms.sp_issue_challan TO __APP__;
GRANT EXECUTE ON FUNCTION tvms.fn_outstanding TO __APP__;
