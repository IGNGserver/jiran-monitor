'use strict';

// Read the public transcript layout only. Never open an account database,
// settings, attachments, thinking, tool results or a provider connection.
const fs = require('node:fs');
const path = require('node:path');
const { grade, testCode } = require('../shared/memberChallenge');

const ROOTS = ['antigravity', 'antigravity-ide', 'antigravity-cli'];
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MODEL = /^(?:models\/)?(?:gemini|claude|gpt|model|openai|orchestrator)(?:[ _./()-][a-z0-9 +_.()/:-]{0,94})?$/i;
const EFFORT = /[-_ (](minimal|low|medium|high|xhigh|extra[-_ ]?high|extra|max)\)?$/i;
const MAX_BYTES = 4 * 1024 * 1024;

function parseAntigravity(text, source, truncated = false) {
  const rows = [];
  const seen = new Set();
  let exchange = 0;
  let trial = '';
  for (const line of text.split('\n')) {
    if (!line || line.length > 1024 * 1024) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    if (step?.source === 'USER_EXPLICIT' && step.type === 'USER_INPUT') {
      exchange++;
      trial = testCode(step.content);
      continue;
    }
    if (step?.source !== 'MODEL' || step.status !== 'DONE' || step.type !== 'PLANNER_RESPONSE') continue;
    if (Number.isInteger(step.step_index)) {
      if (seen.has(step.step_index)) continue;
      seen.add(step.step_index);
    }
    const timestamp = Date.parse(step.created_at);
    if (!Number.isFinite(timestamp)) continue;
    const raw = typeof step.model === 'string' && MODEL.test(step.model) ? step.model : '';
    const suffix = raw.match(EFFORT);
    const effort = suffix?.[1]?.toLowerCase().replace(/^extra(?:[-_ ]?high)?$/, 'xhigh') || '';
    // A client label is neither a requested/returned pair nor a backend ID.
    rows.push({
      source, timestamp: new Date(timestamp).toISOString(), exchange: truncated ? null : exchange || null,
      group: exchange || null, clientModel: raw.replace(EFFORT, ''), label: raw, effort,
      ...(trial ? { trial, marks: grade(step.content, trial) } : {})
    });
  }
  return rows;
}

function directory(base, ...parts) {
  for (const part of parts) {
    base = path.join(base, part);
    if (!fs.lstatSync(base).isDirectory()) return null;
  }
  return base;
}

// This runs only in the evidence worker. Bound traversal, bytes and replies.
// A stamp lets an unchanged transcript stay in the monitor's in-memory index.
function scanAntigravity({ home, since, known = {} }) {
  const files = new Map();
  let partial = false;
  const unavailable = error => { if (error.code !== 'ENOENT') partial = true; };
  for (const source of ROOTS) {
    try {
      const base = directory(home, '.gemini', source, 'brain');
      if (!base) continue;
      const entries = fs.readdirSync(base, { withFileTypes: true });
      if (entries.length > 1500) partial = true;
      for (const entry of entries.slice(0, 1500)) {
        if (!UUID.test(entry.name) || !entry.isDirectory()) continue;
        try {
          const dir = directory(base, entry.name, '.system_generated', 'logs');
          if (!dir) continue;
          const file = path.join(dir, 'transcript.jsonl');
          const info = fs.lstatSync(file);
          if (!info.isFile() || info.mtimeMs < since || info.size === 0) continue;
          const sessionId = entry.name;
          if (files.has(sessionId) && files.get(sessionId).at >= info.mtimeMs) continue;
          files.set(sessionId, { sessionId, file, source, at: info.mtimeMs, stamp: [source, info.mtimeMs, info.size].join(':') });
        } catch (error) { unavailable(error); }
      }
    } catch (error) { unavailable(error); }
  }
  const entries = [];
  let budget = 16 * 1024 * 1024;
  let more = false;
  if (files.size > 500) partial = true;
  for (const { sessionId, stamp, source, file } of [...files.values()].sort((a, b) => b.at - a.at).slice(0, 500)) {
    const entry = { sessionId, stamp };
    if (known[sessionId] === stamp) { entries.push(entry); continue; }
    if (budget <= 0) { more = true; continue; }
    try {
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      try {
        const size = fs.fstatSync(fd).size;
        const start = Math.max(0, size - MAX_BYTES);
        const buf = Buffer.alloc(size - start);
        const length = fs.readSync(fd, buf, 0, buf.length, start);
        budget -= Math.max(65536, length);
        const startOfLine = start ? buf.indexOf(10) + 1 : 0;
        const rows = parseAntigravity(buf.toString('utf8', startOfLine, length), source, start > 0);
        entry.rows = rows.slice(-2000);
        entry.partial = start > 0 || rows.length > 2000;
        entries.push(entry);
      } finally { fs.closeSync(fd); }
    } catch (error) { unavailable(error); }
  }
  return { entries, partial, more };
}

module.exports = { scanAntigravity, parseAntigravity };
