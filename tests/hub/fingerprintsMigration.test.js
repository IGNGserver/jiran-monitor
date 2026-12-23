'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { migrationFiles, statements } = require('../../migrations/run');

const file = path.join(__dirname, '..', '..', 'migrations', '011_hub_model_fingerprints.sql');
const sql = fs.readFileSync(file, 'utf8');
const tables = [
  'hub_fp_control', 'hub_fp_profiles', 'hub_fp_bindings', 'hub_fp_runs', 'hub_fp_samples',
  'hub_fp_references', 'hub_fp_incidents', 'hub_fp_reservations', 'hub_fp_origin_holds', 'hub_fp_audit'
];

test('fingerprint migration is additive, idempotent and ordered after 009', () => {
  const files = migrationFiles();
  const index = files.indexOf('011_hub_model_fingerprints.sql');
  assert.ok(index > files.indexOf('009_usage_daily_facts.sql'));
  assert.equal(files.filter(name => name.startsWith('011_')).length, 1);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b|\bALTER\s+TABLE\b|\bDELETE\s+FROM\b|\bTRUNCATE\b/i);
  for (const table of tables) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\s*\\(`), table);
  }
  assert.match(sql, /INSERT IGNORE INTO hub_fp_control \(id\) VALUES \(1\)/);
  const parsed = statements(sql);
  const creates = parsed.filter(statement => /CREATE TABLE IF NOT EXISTS/.test(statement));
  assert.equal(creates.length, tables.length);
  assert.equal(parsed.filter(statement => /INSERT IGNORE INTO hub_fp_control/.test(statement)).length, 1);
  assert.equal(creates.every(statement => /ENGINE=InnoDB/.test(statement)), true);
  assert.equal(creates.every(statement => /DEFAULT CHARSET=utf8mb4/.test(statement)), true);
});

test('fingerprint schema keeps identity keys binary, timestamps UTC millisecond precision and projections bounded', () => {
  assert.match(sql, /id CHAR\(36\) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY/);
  assert.match(sql, /envelope JSON NOT NULL/);
  assert.match(sql, /UNIQUE KEY fp_active_profile \(active_profile_id\)/);
  assert.match(sql, /UNIQUE KEY fp_operation \(operation_id\)/);
  assert.match(sql, /UNIQUE KEY fp_slot \(profile_id, slot_at\)/);
  assert.match(sql, /UNIQUE KEY fp_incident_active \(active_key\)/);
  assert.match(sql, /feed_rev BIGINT UNSIGNED NOT NULL DEFAULT 1/);
  assert.match(sql, /dispatch_enabled BOOLEAN NOT NULL DEFAULT TRUE/);
  assert.match(sql, /review_required BOOLEAN NOT NULL DEFAULT FALSE/);
  // MANUAL is reserved on earlier MySQL 8.4 patch releases.
  assert.match(sql, /`manual` BOOLEAN NOT NULL/);
  assert.match(sql, /KEY fp_queue \(state, queued_at, id\)/);
  assert.match(sql, /KEY fp_lease \(state, lease_until\)/);
  assert.match(sql, /KEY fp_window \(reserved_at\)/);
  assert.match(sql, /KEY fp_route \(route_key, reserved_at\)/);
  assert.match(sql, /KEY fp_origin \(origin_key, reserved_at\)/);
  assert.match(sql, /KEY fp_audit_age \(at_time, id\)/);
  assert.doesNotMatch(sql, /DATETIME(?!\(3\))/, 'all timestamps use DATETIME(3)');
  const columnsOnly = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(columnsOnly, /apiKey|secret|password|prompt|response_body/i);
  assert.match(sql, /FOREIGN KEY \(run_id\) REFERENCES hub_fp_runs\(id\) ON DELETE CASCADE/);
  assert.equal((sql.match(/ON DELETE CASCADE/g) || []).length, 1, 'only sample retention cascades');
  assert.equal((sql.match(/FOREIGN KEY \(profile_id\) REFERENCES hub_fp_profiles\(id\)(?! ON DELETE)/g) || []).length, 4,
    'profile tombstones stay restrictive');
  assert.match(sql, /actor_kind VARCHAR\(24\)/);
  assert.match(sql, /active_key VARCHAR\(120\) CHARACTER SET ascii COLLATE ascii_bin NULL/);
});
