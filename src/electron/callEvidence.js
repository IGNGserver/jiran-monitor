'use strict';

const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

// Session lookup can walk a large transcript tree and parse a whole JSONL
// file. Keep that synchronous work away from the Electron message pump.
if (!isMainThread) {
  const { readCallEvidence } = require('../shared/sessionDetail');
  parentPort.postMessage(readCallEvidence(workerData));
}

function loadCallEvidence({ client, sessionId, home }, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { client, sessionId, home } });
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
