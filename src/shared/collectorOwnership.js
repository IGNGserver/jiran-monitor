'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { claimAgentPidFile, findLiveOwner, isProcessAlive, parseAgentPidRecord } = require('./agentPidFile');
const { pidFileCandidates, sharedDataDir } = require('./config');

// Scope compares a destination, never a credential. Do not put the Hub URL or
// the device name into a PID file. Unscoped legacy agents retain priority.
function collectorScope(deviceId, hubUrl) {
  const url = new URL(hubUrl);
  const destination = url.origin + url.pathname.replace(/\/+$/, '');
  return crypto.createHash('sha256').update(JSON.stringify([String(deviceId).trim(), destination])).digest('hex');
}

function desktopPath(options) {
  return options.desktopPath || path.join(sharedDataDir(options), 'desktop-collector.pid');
}

// Only called by a desktop holding its lease. Agents that advertise a scope
// wait for the lease to be released, so we can flush the last throttled
// archive before yielding. Older agents may already be writing.
function canFlushDesktopArchive(paths, options) {
  try {
    const owner = findLiveOwner(paths, { ...options, strict: true });
    return !owner || Boolean(owner.scope);
  } catch (_) {
    return false;
  }
}

// The agent first publishes agent.pid (intent), then waits for Electron to
// acknowledge that its uploader and archive writer have stopped. Even a very
// short --once run cannot disappear between two desktop polls.
async function waitForDesktop(scope, options = {}) {
  const file = desktopPath(options);
  const timeoutMs = options.timeoutMs ?? 15_000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const owner = findLiveOwner([file], { ...options, strict: true });
    if (!owner) return;
    if (owner.scope && scope && owner.scope !== scope) {
      throw Object.assign(new Error('The active desktop uses a different device ID or Hub. Match the settings or use a separate JIRAN_SHARED_DIR.'), {
        code: 'collector_scope_mismatch'
      });
    }
    if (Date.now() >= deadline) {
      throw Object.assign(new Error('Timed out waiting for the desktop collector to yield.'), { code: 'collector_handoff_timeout' });
    }
    await (options.sleep || delay)(100);
  }
}

// Poll asynchronously to avoid synchronous file reads on Electron's idle
// thread. Only transitions touch the runtime. Recheck under the desktop lease
// at startup and after every transition to close the simultaneous-start race.
function observeCollectorOwner(options) {
  const paths = options.pidPaths || pidFileCandidates(options);
  const file = desktopPath(options);
  const scope = options.scope;
  const fsApi = options.fs || fs;
  const alive = options.isAlive || isProcessAlive;
  const self = options.pid || process.pid;
  let lease = null;
  let previous = null;
  let timer = null;
  let closed = false;
  let releasing = null;
  let running = false;

  function start() {
    let owner = findLiveOwner(paths, { ...options, strict: true });
    if (!owner) {
      lease = claimAgentPidFile({ ...options, pidPath: file, pidPaths: [file], scope });
      owner = findLiveOwner(paths, { ...options, strict: true });
      if (owner) {
        lease.release();
        lease = null;
      }
    }
    previous = owner;
    const conflict = Boolean(owner?.scope && scope && owner.scope !== scope);
    options.start({ owner, conflict });
    running = true;
  }

  function release() {
    if (releasing) return releasing;
    const held = lease;
    running = false;
    releasing = Promise.resolve(options.stop()).then(() => {
      held?.release();
      lease = null;
    }).finally(() => { releasing = null; });
    return releasing;
  }

  async function check() {
    if (closed) return;
    try {
      let owner = null;
      for (const candidate of paths) {
        let raw;
        try { raw = await fsApi.promises.readFile(candidate, 'utf8'); }
        catch (error) {
          if (error?.code === 'ENOENT') continue;
          throw error;
        }
        const record = parseAgentPidRecord(raw);
        if (!record) throw Object.assign(new Error('Invalid agent PID record'), { code: 'agent_pid_invalid' });
        if (record.pid !== self && alive(record.pid)) {
          owner = record;
          break;
        }
      }
      if (closed) return;
      // The requester checks this same scope and will fail before collecting.
      // Keep the existing desktop lease until the conflicting request exits.
      if (running && lease && owner?.scope && scope && owner.scope !== scope) return;
      if (running && owner?.pid === previous?.pid && owner?.instanceId === previous?.instanceId) return;
      await release();
      if (!closed) start();
    } catch (error) {
      // Preserve the lease if a drain failed. On an unreadable PID, retire
      // any active writer before reporting the error and retry next poll.
      if (running) {
        try { await release(); } catch (stopError) { options.onError?.(stopError); }
      }
      options.onError?.(error);
    } finally {
      if (!closed) schedule();
    }
  }

  function schedule() {
    timer = (options.setTimer || setTimeout)(check, 1000);
    timer?.unref?.();
  }

  try { start(); }
  catch (error) { options.onError?.(error); }
  schedule();
  return {
    stop() {
      closed = true;
      (options.clearTimer || clearTimeout)(timer);
      return release();
    }
  };
}

module.exports = { canFlushDesktopArchive, collectorScope, observeCollectorOwner, waitForDesktop };
