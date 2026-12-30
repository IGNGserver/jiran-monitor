-- No backfill at startup. All retention is opt-in.
CREATE TABLE IF NOT EXISTS usage_storage_policy (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  raw_days SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  hourly_days SMALLINT UNSIGNED NOT NULL DEFAULT 180,
  include_deleted BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at DATETIME(3) NULL,
  processed BIGINT UNSIGNED NOT NULL DEFAULT 0,
  last_error VARCHAR(64) NULL
) ENGINE=InnoDB;

INSERT INTO usage_storage_policy (id) VALUES (1) ON DUPLICATE KEY UPDATE id = 1;

-- Intern repeated labels once across devices, hours and days.
CREATE TABLE IF NOT EXISTS usage_dimensions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  digest BINARY(32) NOT NULL UNIQUE,
  client VARCHAR(100) NOT NULL,
  session_id VARCHAR(255) NOT NULL,
  model VARCHAR(255) NOT NULL,
  provider VARCHAR(255) NOT NULL,
  project_id VARCHAR(255) NOT NULL,
  project_label VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS usage_rollups (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(191) NOT NULL,
  grain ENUM('hour','day') NOT NULL,
  bucket_at DATETIME(3) NOT NULL,
  dimension_id BIGINT UNSIGNED NOT NULL,
  first_at DATETIME(3) NOT NULL,
  last_at DATETIME(3) NOT NULL,
  event_count BIGINT UNSIGNED NOT NULL,
  input_tokens DECIMAL(38,0) UNSIGNED NOT NULL,
  output_tokens DECIMAL(38,0) UNSIGNED NOT NULL,
  cache_read_tokens DECIMAL(38,0) UNSIGNED NOT NULL,
  cache_write_tokens DECIMAL(38,0) UNSIGNED NOT NULL,
  reasoning_tokens DECIMAL(38,0) UNSIGNED NOT NULL,
  message_count_delta DECIMAL(38,0) UNSIGNED NOT NULL,
  cost_usd DECIMAL(38,10) NOT NULL,
  credits DECIMAL(38,10) NOT NULL,
  UNIQUE KEY uq_usage_bucket (device_id, grain, bucket_at, dimension_id),
  KEY idx_usage_bucket_time (bucket_at),
  CONSTRAINT fk_usage_bucket_device FOREIGN KEY (device_id) REFERENCES devices(device_id),
  CONSTRAINT fk_usage_bucket_dimension FOREIGN KEY (dimension_id) REFERENCES usage_dimensions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
