'use strict';

const { project } = require('./service');

function createReportSummary({ store, invalidate, logger, clock = Date.now }) {
  let rows = [];
  let fallback = false;
  let pending;
  let timer;
  let cleanup;
  let stopped = false;
  let deadline = Infinity;
  let retryAt = Infinity;

  function arm() {
    clearTimeout(timer);
    deadline = retryAt;
    const now = clock();
    rows = rows.filter(row => row.expires_at > now);
    for (const row of rows) {
      if (row.stale_at > now) deadline = Math.min(deadline, +row.stale_at);
      deadline = Math.min(deadline, +row.expires_at);
    }
    if (!stopped && Number.isFinite(deadline)) {
      timer = setTimeout(() => {
        // A wall-clock adjustment can leave a monotonic timer firing early.
        if (clock() < deadline) arm();
        else check();
      }, Math.max(1, deadline - now));
      timer.unref?.();
    }
  }

  function check() {
    if (stopped || clock() < deadline) return;
    if (clock() >= retryAt) reload();
    else arm();
    invalidate();
  }

  function reload(clear = false) {
    if (stopped) return;
    if (clear) rows = [];
    retryAt = Infinity;
    arm();
    // A later commit may start a new query before this one completes. Never
    // let the earlier read restore rows hidden by a disable/revoke/delete.
    const read = store.visible(new Date(clock())).then(result => {
      if (pending !== read || stopped) return;
      rows = result;
      fallback = false;
    }).catch(() => {
      if (pending !== read || stopped) return;
      fallback = true;
      retryAt = clock() + 30000;
      logger.warn?.('[hub-quota] reporting storage unavailable');
    }).finally(() => {
      if (pending === read && !stopped) arm();
    });
    pending = read;
    return read;
  }

  return {
    check,
    changed(clear) {
      reload(clear);
      invalidate();
    },
    async combine(managed) {
      await (pending || reload());
      const now = clock();
      const providers = rows.filter(row => row.expires_at > now).map(row => project(row, row, now, fallback));
      if (!providers.length) return managed;
      const latest = providers.reduce((ms, row) => Math.max(ms, Date.parse(row.lastAttemptAt)), Date.parse(managed.updatedAt) || 0);
      return { ...managed, updatedAt: new Date(latest).toISOString(), providers: [...managed.providers, ...providers] };
    },
    start() {
      reload();
      cleanup = setInterval(() => {
        store.cleanup(new Date(clock() - 7 * 86400000)).catch(() => logger.warn?.('[hub-quota] cleanup failed'));
      }, 3600000);
      cleanup.unref?.();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(cleanup);
      return pending;
    }
  };
}

module.exports = { createReportSummary };
