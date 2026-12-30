'use strict';

// Explicit column lists keep the snapshot and authorization domains separate.
// All timestamps are Date values on the existing UTC mysql2 connection.
const sourceColumns = [
  'source_id', 'source_name', 'source_kind', 'enabled', 'key_id', 'key_digest', 'key_version',
  'stale_after_seconds', 'expire_after_seconds', 'account_limit', 'last_report_at', 'last_updated_at',
  'created_at', 'updated_at', 'revoked_at'
];
const reportColumns = [
  'report_id', 'source_id', 'provider', 'external_id', 'display_name', 'plan_label', 'status',
  'windows_json', 'balance_json', 'observed_at', 'payload_digest', 'last_attempt_at', 'last_attempt_digest',
  'received_at', 'stale_at', 'expires_at', 'created_at', 'updated_at'
];

function createQuotaStore(pool, transaction) {
  return {
    async lookup(keyId) {
      const [rows] = await pool.execute(
        'SELECT source_id, enabled, key_digest, key_version, revoked_at FROM hub_quota_sources WHERE key_id = ?', [keyId]);
      return rows[0];
    },
    async directory(id, visibleAt = null) {
      const condition = id ? 'AND a.report_id = ?' : visibleAt
        ? "AND (r.expires_at > ? OR NULLIF(a.observations->>'$.validUntil', 'null') > ?)" : '';
      const params = id ? [id] : visibleAt ? [visibleAt, visibleAt.toISOString()] : [];
      const [rows] = await pool.execute(`SELECT a.report_id, a.source_id, a.provider, a.display_name,
        a.preferences, ${id ? 'a.observations' : "JSON_REMOVE(a.observations, '$.history')"} AS observations, s.source_name, s.source_kind, r.plan_label, r.status, r.windows_json,
        r.balance_json, r.observed_at, r.last_attempt_at, r.received_at, r.stale_at, r.expires_at
        FROM hub_reported_accounts a JOIN hub_quota_sources s ON s.source_id = a.source_id
        LEFT JOIN hub_quota_reports r ON r.report_id = a.report_id
        WHERE s.enabled = 1 AND s.revoked_at IS NULL AND s.key_digest IS NOT NULL
        ${condition} ORDER BY a.source_id, a.provider, a.report_id`, params);
      return rows;
    },
    updatePreferences(id, merge) {
      return transaction(async connection => {
        const [rows] = await connection.execute(`SELECT a.preferences FROM hub_quota_sources s
          JOIN hub_reported_accounts a ON s.source_id = a.source_id
          WHERE a.report_id = ? AND s.enabled = 1 AND s.revoked_at IS NULL AND s.key_digest IS NOT NULL
          FOR UPDATE`, [id]);
        if (!rows.length) return null;
        const next = merge(rows[0].preferences);
        await connection.execute('UPDATE hub_reported_accounts SET preferences = ? WHERE report_id = ?',
          [JSON.stringify(next), id]);
        return next;
      });
    },
    async visible(now) {
      const [rows] = await pool.execute(`SELECT r.source_id, r.report_id, r.provider, r.display_name,
        r.plan_label, r.status, r.windows_json, r.balance_json, r.observed_at, r.last_attempt_at,
        r.received_at, r.stale_at, r.expires_at, s.source_name, s.source_kind, a.preferences
        FROM hub_quota_reports r JOIN hub_quota_sources s ON r.source_id = s.source_id
        LEFT JOIN hub_reported_accounts a ON a.report_id = r.report_id
        WHERE s.enabled = 1 AND s.revoked_at IS NULL AND s.key_digest IS NOT NULL AND r.expires_at > ?
        ORDER BY r.source_id, r.provider, r.report_id`, [now]);
      return rows;
    },
    async list(now) {
      const [rows] = await pool.execute(`SELECT s.source_id, s.source_name, s.source_kind, s.enabled,
        s.key_digest IS NOT NULL AS key_configured, s.key_version, s.stale_after_seconds,
        s.expire_after_seconds, s.account_limit, s.last_report_at, s.last_updated_at, s.created_at,
        s.updated_at, s.revoked_at, SUM(IF(r.report_id IS NOT NULL OR NULLIF(a.observations->>'$.validUntil', 'null') > ?, 1, 0)) AS account_count,
        SUM(IF(r.stale_at > ? AND r.status = 'ok', 1, 0)) AS fresh_count,
        SUM(IF(r.expires_at > ? AND (r.stale_at <= ? OR r.status <> 'ok'), 1, 0)) AS stale_count
        FROM hub_quota_sources s LEFT JOIN hub_reported_accounts a ON s.source_id = a.source_id
        LEFT JOIN hub_quota_reports r ON r.report_id = a.report_id
        GROUP BY s.source_id ORDER BY s.source_id`, [now.toISOString(), now, now, now]);
      return rows;
    },
    async cleanup(before) {
      await pool.execute('DELETE FROM hub_quota_reports WHERE expires_at <= ? ORDER BY expires_at, report_id LIMIT 100', [before]);
    },
    write(work) {
      return transaction(async connection => {
        // Serialize capacity decisions across sources (at most eight rows). A
        // consistent lock order also orders revocation against in-flight writes.
        const [sources] = await connection.query('SELECT * FROM hub_quota_sources ORDER BY source_id FOR UPDATE');
        return work({
          sources,
          async reports() {
            const [rows] = await connection.query('SELECT * FROM hub_quota_reports ORDER BY source_id, provider, external_id FOR UPDATE');
            return rows;
          },
          async identities(sourceId) {
            const [rows] = await connection.execute(`SELECT report_id, source_id, provider, external_id, display_name
              FROM hub_reported_accounts WHERE source_id = ? FOR UPDATE`, [sourceId]);
            return rows;
          },
          async observations(ids) {
            if (!ids.length) return [];
            const [rows] = await connection.query('SELECT report_id, observations FROM hub_reported_accounts WHERE report_id IN (?) FOR UPDATE', [ids]);
            return rows;
          },
          async activeCounts(sourceId, now) {
            // Reserve capacity for retained quota rows as well as model-only members.
            const [rows] = await connection.execute(`SELECT COUNT(*) AS total,
              SUM(IF(a.source_id = ?, 1, 0)) AS own
              FROM hub_reported_accounts a LEFT JOIN hub_quota_reports r ON r.report_id = a.report_id
              WHERE r.report_id IS NOT NULL OR NULLIF(a.observations->>'$.validUntil', 'null') > ?`, [sourceId, now.toISOString()]);
            return rows[0];
          },
          async saveObservations(items) {
            const values = items.map(r => [r.report_id, r.source_id, r.provider, r.external_id, r.display_name, JSON.stringify(r.observations)]);
            await connection.query(`INSERT INTO hub_reported_accounts
              (report_id, source_id, provider, external_id, display_name, observations) VALUES ?
              ON DUPLICATE KEY UPDATE observations = VALUES(observations)`, [values]);
          },
          async saveSource(source, create) {
            if (create) {
              await connection.execute(`INSERT INTO hub_quota_sources (${sourceColumns.join()}) VALUES
                (${sourceColumns.map(() => '?').join()})`, sourceColumns.map(key => source[key]));
            } else {
              const fields = sourceColumns.slice(1);
              await connection.execute(`UPDATE hub_quota_sources SET ${fields.map(key => key + ' = ?').join()}
                WHERE source_id = ?`, [...fields.map(key => source[key]), source.source_id]);
            }
          },
          async remove(id) {
            await connection.execute('DELETE FROM hub_quota_sources WHERE source_id = ?', [id]);
          },
          async saveReports(rows) {
            if (!rows.length) return;
            const identities = rows.map(r => [r.report_id, r.source_id, r.provider, r.external_id, r.display_name]);
            await connection.query(`INSERT INTO hub_reported_accounts
              (report_id, source_id, provider, external_id, display_name) VALUES ?
              ON DUPLICATE KEY UPDATE display_name = VALUES(display_name)`, [identities]);
            const values = rows.map(row => reportColumns.map(key =>
              key.endsWith('_json') && row[key] !== null ? JSON.stringify(row[key]) : row[key]));
            // Only rows that passed the attempt-time guard under lock reach this batch.
            const mutable = reportColumns.slice(4).filter(key => key !== 'created_at');
            await connection.query(`INSERT INTO hub_quota_reports (${reportColumns.join()}) VALUES ?
              ON DUPLICATE KEY UPDATE ${mutable.map(key => key + ' = VALUES(' + key + ')').join()}`, [values]);
          }
        });
      });
    }
  };
}

module.exports = { createQuotaStore };
