-- A reporting source owns identity. Quota rows are disposable snapshots.
CREATE TABLE IF NOT EXISTS hub_reported_accounts (
  report_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  source_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provider VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  external_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  display_name VARCHAR(64) NOT NULL DEFAULT '',
  preferences JSON NULL,
  observations JSON NULL,
  UNIQUE KEY uq_reported_account (source_id, provider, external_id),
  CONSTRAINT fk_reported_source FOREIGN KEY (source_id)
    REFERENCES hub_quota_sources(source_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO hub_reported_accounts (report_id, source_id, provider, external_id, display_name)
SELECT report_id, source_id, provider, external_id, display_name FROM hub_quota_reports
ON DUPLICATE KEY UPDATE report_id = hub_reported_accounts.report_id;

SET @directory_ddl = IF(EXISTS(
  SELECT 1 FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hub_accounts' AND COLUMN_NAME = 'directory_preferences'
), 'SELECT 1', 'ALTER TABLE hub_accounts ADD COLUMN directory_preferences JSON NULL');
PREPARE directory_stmt FROM @directory_ddl;
EXECUTE directory_stmt;
DEALLOCATE PREPARE directory_stmt;
