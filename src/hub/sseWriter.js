'use strict';

const { constants, createGzip } = require('node:zlib');
const { negotiateEncoding } = require('../shared/http');

const SSE_WRITE_TIMEOUT_MS = 45 * 1000;

// A typical summary fits inside DEFLATE's 32 KiB history window. Searching
// that window for unchanged fields pays off across updates. Spend less CPU
// on larger summaries and on full streams that can grow to several MiB.
function compressionLevel(summaryBytes) {
  if (!summaryBytes || summaryBytes > 128 * 1024) return 2;
  return summaryBytes <= 32 * 1024 ? 6 : 5;
}

// One continuous gzip stream per connection. Flush at every SSE boundary,
// including heartbeats, so EventSource and streaming fetch see each event
// immediately. Independent gzip members would break single-member decoders.
function createSseWriter(res, { timeoutMs = SSE_WRITE_TIMEOUT_MS, summaryBytes = null } = {}) {
  const gzip = negotiateEncoding(res, { brotli: false }) === 'gzip';
  const output = gzip ? createGzip({
    level: compressionLevel(summaryBytes),
    memLevel: 6,
    flush: constants.Z_SYNC_FLUSH,
    // Every non-empty write applies backpressure until the transform accepts
    // the next frame. Never accumulate raw fleet snapshots in a zlib queue.
    writableHighWaterMark: 1,
    readableHighWaterMark: 1
  }) : res;
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    vary: 'accept-encoding',
    ...(gzip ? { 'content-encoding': 'gzip' } : {})
  });
  if (gzip) {
    output.on('error', () => res.destroy());
    res.once('close', () => output.destroy());
    output.pipe(res);
  }

  let closed = false;
  let drainTimer = null;
  // One latest payload per fixed event kind. An alert invalidates the entire
  // open set, so even a stalled subscriber never needs a queue of alert IDs.
  const pending = new Map();

  function onDrain() {
    clearTimeout(drainTimer);
    drainTimer = null;
    while (!drainTimer && pending.size) {
      const [kind, payload] = pending.entries().next().value;
      pending.delete(kind);
      if (!write(payload, kind)) break;
    }
  }

  function write(payload, kind = 'data') {
    if (closed || res.destroyed || res.writableEnded) return false;
    if (drainTimer) {
      if (kind === 'heartbeat' && pending.size) return true;
      pending.delete('heartbeat');
      pending.set(kind, payload);
      return true;
    }
    try {
      if (output.write(payload)) return true;
    } catch (_) {
      res.destroy();
      return false;
    }
    // A large healthy snapshot often reaches the high-water mark. Bound
    // the wait for the pipe to drain with a hard deadline for a stall.
    output.once('drain', onDrain);
    drainTimer = setTimeout(() => res.destroy(), timeoutMs);
    drainTimer.unref?.();
    return true;
  }

  function end() {
    if (closed) return;
    closed = true;
    pending.clear();
    clearTimeout(drainTimer);
    output.off('drain', onDrain);
    // Revocation and shutdown have already released this connection's
    // deadline. Do not wait for a stalled socket to flush a gzip trailer.
    if (res.writableNeedDrain && !res.destroyed) res.destroy();
    if (res.destroyed || res.writableEnded) {
      if (gzip) output.destroy();
    } else {
      output.end();
    }
  }

  return { write, end };
}

module.exports = { createSseWriter };
