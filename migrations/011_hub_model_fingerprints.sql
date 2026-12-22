-- Model fingerprint tables. Additive only; the migration runner applies this
-- file once under an advisory lock. All state transitions serialize on the
-- singleton `hub_fp_control` row, so no provider/network IO may run while that
-- row is locked. JSON columns hold bounded projections only (never credentials,
-- raw provider bodies, prompts or replies); encrypted bindings live separately.

CREATE TABLE IF NOT EXISTS hub_fp_control (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  feed_rev BIGINT UNSIGNED NOT NULL DEFAULT 1,
  dispatch_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_tick_at DATETIME(3) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
INSERT IGNORE INTO hub_fp_control (id) VALUES (1);

CREATE TABLE IF NOT EXISTS hub_fp_profiles (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  config_rev BIGINT UNSIGNED NOT NULL,
  config_json JSON NOT NULL,
  runtime_json JSON NOT NULL,
  due_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY fp_profile_due (deleted_at, due_at, id),
  KEY fp_profile_list (deleted_at, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_bindings (
  profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  kind VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'api_key',
  binding_rev BIGINT UNSIGNED NOT NULL,
  key_version CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  envelope JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  KEY fp_binding_key (key_version, profile_id),
  CONSTRAINT fk_fp_binding_profile FOREIGN KEY (profile_id) REFERENCES hub_fp_profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_runs (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  active_profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  config_rev BIGINT UNSIGNED NOT NULL,
  evidence_rev BIGINT UNSIGNED NOT NULL,
  binding_rev BIGINT UNSIGNED NOT NULL,
  source VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  operation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  slot_at DATETIME(3) NULL,
  snapshot JSON NOT NULL,
  state VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  planned TINYINT UNSIGNED NOT NULL,
  sent TINYINT UNSIGNED NOT NULL DEFAULT 0,
  valid TINYINT UNSIGNED NOT NULL DEFAULT 0,
  outcome VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL,
  identity VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  behavior VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reference_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reason_codes JSON NULL,
  summary JSON NULL,
  error_code VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL,
  lease_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  lease_until DATETIME(3) NULL,
  queued_at DATETIME(3) NOT NULL,
  started_at DATETIME(3) NULL,
  finished_at DATETIME(3) NULL,
  retry_at DATETIME(3) NULL,
  UNIQUE KEY fp_active_profile (active_profile_id),
  UNIQUE KEY fp_operation (operation_id),
  UNIQUE KEY fp_slot (profile_id, slot_at),
  KEY fp_queue (state, queued_at, id),
  KEY fp_lease (state, lease_until),
  KEY fp_history (profile_id, queued_at, id),
  KEY fp_time (queued_at, id),
  KEY fp_finished (finished_at, id),
  CONSTRAINT fk_fp_run_profile FOREIGN KEY (profile_id) REFERENCES hub_fp_profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_samples (
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ordinal SMALLINT UNSIGNED NOT NULL,
  task_id VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL,
  repeat_of SMALLINT UNSIGNED NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'dispatched',
  observation JSON NULL,
  sent_at DATETIME(3) NOT NULL,
  completed_at DATETIME(3) NULL,
  PRIMARY KEY (run_id, ordinal),
  KEY fp_sample_age (sent_at, run_id),
  CONSTRAINT fk_fp_sample_run FOREIGN KEY (run_id) REFERENCES hub_fp_runs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_references (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  evidence_rev BIGINT UNSIGNED NOT NULL,
  source_run_ids JSON NOT NULL,
  recipe_version VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  evaluator_version VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  features JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  retired_at DATETIME(3) NULL,
  KEY fp_reference_profile (profile_id, evidence_rev, created_at),
  KEY fp_reference_age (retired_at, id),
  CONSTRAINT fk_fp_reference_profile FOREIGN KEY (profile_id) REFERENCES hub_fp_profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_incidents (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  evidence_rev BIGINT UNSIGNED NOT NULL,
  family VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  cause VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL,
  active_key VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL,
  severity VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  rev BIGINT UNSIGNED NOT NULL DEFAULT 1,
  first_run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  last_run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  first_seen DATETIME(3) NOT NULL,
  last_seen DATETIME(3) NOT NULL,
  occurrences INT UNSIGNED NOT NULL DEFAULT 1,
  acknowledged_at DATETIME(3) NULL,
  resolved_at DATETIME(3) NULL,
  resolution VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  summary JSON NULL,
  UNIQUE KEY fp_incident_active (active_key),
  KEY fp_inbox (state, severity, last_seen, id),
  KEY fp_incident_profile (profile_id, last_seen, id),
  KEY fp_incident_age (resolved_at, id),
  CONSTRAINT fk_fp_incident_profile FOREIGN KEY (profile_id) REFERENCES hub_fp_profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_reservations (
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  origin_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  route_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reserved_at DATETIME(3) NOT NULL,
  request_count SMALLINT UNSIGNED NOT NULL,
  output_ceiling INT UNSIGNED NOT NULL,
  input_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  `manual` BOOLEAN NOT NULL,
  KEY fp_window (reserved_at),
  KEY fp_route (route_key, reserved_at),
  KEY fp_origin (origin_key, reserved_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_origin_holds (
  origin_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  blocked_until DATETIME(3) NOT NULL,
  reason VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL,
  review_required BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at DATETIME(3) NOT NULL,
  KEY fp_hold_age (blocked_until),
  KEY fp_hold_review (review_required, blocked_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS hub_fp_audit (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  at_time DATETIME(3) NOT NULL,
  action VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_kind VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'owner',
  profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  incident_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  config_rev BIGINT UNSIGNED NULL,
  reason VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NULL,
  KEY fp_audit_age (at_time, id),
  KEY fp_audit_profile (profile_id, at_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
