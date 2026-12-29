-- MySQL commits DDL independently of the migration ledger. Guard each addition
-- so a restart can resume after any successfully added column.
SET @account_probe_ddl = IF(EXISTS(
  SELECT 1 FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hub_accounts' AND COLUMN_NAME = 'quota_probe_enabled'
), 'SELECT 1', 'ALTER TABLE hub_accounts ADD COLUMN quota_probe_enabled BOOLEAN NOT NULL DEFAULT TRUE');
PREPARE account_probe_stmt FROM @account_probe_ddl;
EXECUTE account_probe_stmt;
DEALLOCATE PREPARE account_probe_stmt;

SET @account_probe_ddl = IF(EXISTS(
  SELECT 1 FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hub_accounts' AND COLUMN_NAME = 'fingerprint_probe_enabled'
), 'SELECT 1', 'ALTER TABLE hub_accounts ADD COLUMN fingerprint_probe_enabled BOOLEAN NOT NULL DEFAULT FALSE');
PREPARE account_probe_stmt FROM @account_probe_ddl;
EXECUTE account_probe_stmt;
DEALLOCATE PREPARE account_probe_stmt;

SET @account_probe_ddl = IF(EXISTS(
  SELECT 1 FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hub_accounts' AND COLUMN_NAME = 'disclaimer_accepted_version'
), 'SELECT 1', 'ALTER TABLE hub_accounts ADD COLUMN disclaimer_accepted_version VARCHAR(32) NOT NULL DEFAULT ''''');
PREPARE account_probe_stmt FROM @account_probe_ddl;
EXECUTE account_probe_stmt;
DEALLOCATE PREPARE account_probe_stmt;

SET @account_probe_ddl = IF(EXISTS(
  SELECT 1 FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hub_accounts' AND COLUMN_NAME = 'disclaimer_accepted_at'
), 'SELECT 1', 'ALTER TABLE hub_accounts ADD COLUMN disclaimer_accepted_at DATETIME(3) NULL');
PREPARE account_probe_stmt FROM @account_probe_ddl;
EXECUTE account_probe_stmt;
DEALLOCATE PREPARE account_probe_stmt;

SET @account_probe_ddl = IF(EXISTS(
  SELECT 1 FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hub_accounts' AND COLUMN_NAME = 'fingerprint_config'
), 'SELECT 1', 'ALTER TABLE hub_accounts ADD COLUMN fingerprint_config JSON NULL');
PREPARE account_probe_stmt FROM @account_probe_ddl;
EXECUTE account_probe_stmt;
DEALLOCATE PREPARE account_probe_stmt;

CREATE TABLE IF NOT EXISTS hub_account_fingerprint_runs (
  run_id VARCHAR(128) NOT NULL PRIMARY KEY,
  account_id VARCHAR(128) NOT NULL,
  requested_model VARCHAR(160) NOT NULL,
  expected_model VARCHAR(160) NOT NULL DEFAULT '',
  trigger_source VARCHAR(32) NOT NULL,
  state VARCHAR(32) NOT NULL,
  outcome VARCHAR(64) NOT NULL DEFAULT '',
  reported_model VARCHAR(160) NOT NULL DEFAULT '',
  identity_status VARCHAR(32) NOT NULL DEFAULT 'unknown',
  latency_ms INT UNSIGNED NULL,
  input_tokens INT UNSIGNED NULL,
  output_tokens INT UNSIGNED NULL,
  error_code VARCHAR(128) NOT NULL DEFAULT '',
  error_message VARCHAR(512) NOT NULL DEFAULT '',
  details_json JSON NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  KEY idx_account_runs_account_created (account_id, created_at),
  KEY idx_account_runs_created (created_at),
  CONSTRAINT fk_account_runs_account FOREIGN KEY (account_id) REFERENCES hub_accounts(account_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS hub_account_alerts (
  alert_id VARCHAR(128) NOT NULL PRIMARY KEY,
  account_id VARCHAR(128) NOT NULL,
  run_id VARCHAR(128) NULL,
  kind VARCHAR(64) NOT NULL,
  severity VARCHAR(32) NOT NULL,
  model VARCHAR(160) NOT NULL DEFAULT '',
  expected_model VARCHAR(160) NOT NULL DEFAULT '',
  reported_model VARCHAR(160) NOT NULL DEFAULT '',
  message VARCHAR(512) NOT NULL DEFAULT '',
  state VARCHAR(32) NOT NULL DEFAULT 'open',
  created_at DATETIME(3) NOT NULL,
  acknowledged_at DATETIME(3) NULL,
  resolved_at DATETIME(3) NULL,
  KEY idx_account_alerts_state_created (state, created_at),
  KEY idx_account_alerts_account_state_created (account_id, state, created_at),
  CONSTRAINT fk_account_alerts_account FOREIGN KEY (account_id) REFERENCES hub_accounts(account_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
