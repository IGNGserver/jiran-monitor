'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { QODER_SITE_BY_CLIENT_ID } = require('./qoderCnUsage');

// Canonical roots are stable for the lifetime of a watcher. Resolve them once
// when it is installed, including the separator so sibling names never match.
function createWatchPathMatcher(rootsByClient) {
  const entries = Object.entries(rootsByClient || {}).map(([client, roots]) => ({
    client,
    paths: roots.map((root) => {
      const exact = path.resolve(root);
      return { exact, prefix: exact + path.sep };
    })
  }));
  return (filePath) => {
    if (!filePath || !entries.length) return [];
    const resolved = path.resolve(filePath);
    const matched = [];
    for (const { client, paths } of entries) {
      if (paths.some(({ exact, prefix }) => resolved === exact || resolved.startsWith(prefix))) {
        matched.push(client);
      }
    }
    return matched;
  };
}

function clientsForWatchPath(filePath, rootsByClient) {
  if (!filePath) return [];
  return createWatchPathMatcher(rootsByClient)(filePath);
}

// Escape hatch for filesystems that never deliver native events — network
// mounts, some FUSE drivers, container bind mounts. chokidar has its own
// CHOKIDAR_USEPOLLING override, but that is chokidar's surface, not ours: it
// is undocumented for our users and can change with a dependency bump, so
// support asks would have no stable answer. Resolved here rather than in each
// entry point so the widget and the headless agent cannot drift apart.
// Tri-state on purpose: unset must fall through to the caller's value, which
// is why parseBoolean's fallback semantics don't fit. The default is native on
// every platform — chokidar 4 has no per-platform backend left to differ on,
// and the failure cases it cannot cover are handled by the watch-descriptor
// fallback below rather than by pre-emptively polling everywhere.
//
// Returns undefined when unset, which is what keeps that tri-state readable to
// callers that need to tell "no opinion" from an explicit "never poll".
function watchPollingEnvOverride(env = process.env) {
  const raw = String(env.TOKEN_MONITOR_WATCH_POLLING ?? '').trim().toLowerCase();
  if (!raw) return undefined;
  return !['0', 'false', 'no', 'off'].includes(raw);
}

function resolveWatchUsePolling(preferred, env = process.env) {
  const override = watchPollingEnvOverride(env);
  if (override !== undefined) return override;
  if (typeof preferred === 'boolean') return preferred;
  return false;
}

// Kernel watch descriptors are a per-user budget shared with every other
// watcher on the machine (inotify on Linux, file descriptors on macOS/BSD), and
// editors are the usual heavy consumer — a busy Linux desktop can hand us
// ENOSPC on startup through no fault of ours. chokidar reports that
// asynchronously on the watcher, so without this the watch would just stop
// delivering events and live mode would silently decay to hourly
// reconciliation. Polling needs no descriptors at all, which makes it the
// correct degraded mode rather than merely a slower one. An explicit
// TOKEN_MONITOR_WATCH_POLLING=0 opts out: with native events now the default
// everywhere, suppressing this fallback is the only thing that direction of the
// override still does.
const WATCH_DESCRIPTOR_ERROR_CODES = new Set(['ENOSPC', 'EMFILE', 'ENFILE']);

// Windows only: libuv asserts that the filename ReadDirectoryChangesW hands
// back starts with the directory string it was given, and calls abort() when it
// does not (src/win/fs-event.c). An 8.3 short path such as C:\Users\RUNNER~1\…
// is reported back in its long form and trips exactly that assert, taking the
// whole process down. That is a native abort, so handleWatchError can never see
// it and the polling fallback cannot save us — the only guard is to hand
// chokidar the canonical long path in the first place. Junctions reach the same
// assert by the same route. Identity off Windows, so watch roots elsewhere stay
// byte-identical to the paths tokscale reads.
function canonicalWatchPath(dir) {
  if (process.platform !== 'win32') return dir;
  try { return fs.realpathSync.native(dir); }
  catch (_) { return dir; }
}

// The exporter file may not exist when the watcher starts, so canonicalise its
// existing parent and append the original basename instead of realpathing the
// file itself. This keeps exact-file matching in the same path space as the
// canonical directory root handed to chokidar on Windows.
function canonicalWatchFilePath(file) {
  return path.join(path.resolve(canonicalWatchPath(path.dirname(file))), path.basename(file));
}

function watcherOptions(usePolling, ignored) {
  return {
    ignoreInitial: true,
    persistent: true,
    ...(usePolling
      ? { usePolling: true, interval: 2000, binaryInterval: 5000 }
      : { usePolling: false }),
    ...(ignored ? { ignored } : {}),
    awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 200 }
  };
}

function isQoderSelfWatchEvent(filePath, rootsByClient = {}) {
  // Both the legacy local.db and the desktop main.sqlite use the SQLite `-shm`
  // sidecar suffix. Read-only opens can recreate it, so it is not a data event.
  // Checked across every Qoder client: the sidecar of one site's database is just
  // as much a self-inflicted event as the other's.
  if (!filePath || !path.basename(filePath).toLowerCase().endsWith('-shm')) return false;
  const resolved = path.resolve(filePath);
  return Object.keys(QODER_SITE_BY_CLIENT_ID)
    .flatMap((clientId) => rootsByClient[clientId] || [])
    .some((root) => resolved.startsWith(path.resolve(root) + path.sep));
}

module.exports = {
  WATCH_DESCRIPTOR_ERROR_CODES,
  canonicalWatchFilePath,
  canonicalWatchPath,
  clientsForWatchPath,
  createWatchPathMatcher,
  isQoderSelfWatchEvent,
  resolveWatchUsePolling,
  watchPollingEnvOverride,
  watcherOptions
};
