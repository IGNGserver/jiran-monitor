'use strict';

const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

// Session lookup can walk a large transcript tree and parse a whole JSONL
// file. Keep that synchronous work away from the Electron message pump.
if (!isMainThread) {
  const { readCallEvidence } = require('../shared/sessionDetail');
  if (workerData.antigravity) {
    parentPort.postMessage(require('./antigravityEvidence').scanAntigravity(workerData.antigravity));
  } else if (workerData.batch) {
    const { findSessionFiles } = require('../shared/sessionFiles');
    const path = require('node:path');
    const { batch, home } = workerData;
    const ids = batch.filter(row => row.client === 'claude').map(row => row.sessionId);
    const files = findSessionFiles(path.join(home, '.claude', 'projects'), ids);
    const other = findSessionFiles(path.join(home, '.claude', 'transcripts'), ids.filter(id => !files.has(id)));
    const results = batch.map(({ client, sessionId }) => {
      const file = files.get(sessionId) || other.get(sessionId);
      if (client === 'claude' && !file) return [];
      const rows = readCallEvidence({ client, sessionId, home, membership: true, deps: client === 'claude' ? { file } : {} });
      return rows.slice(-2000).map(row => Object.fromEntries(Object.entries(row)
        .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 256) : value])));
    });
    parentPort.postMessage(results);
  } else parentPort.postMessage(readCallEvidence(workerData));
}

function loadCallEvidence({ client, sessionId, home, batch, antigravity }, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { client, sessionId, home, batch, antigravity } });
    const abort = () => {
      void worker.terminate();
      reject(signal.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => {
      signal?.removeEventListener('abort', abort);
      reject(new Error('Session reader exited without a result'));
    });
  });
}

module.exports = { loadCallEvidence };
