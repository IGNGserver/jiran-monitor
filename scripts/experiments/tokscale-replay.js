'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

// Only the caller's fresh scratch folder is visible to the offline CLI.
// One synthetic project, 200 sessions, 30 events each, spanning UTC days.
function scanReports(binary, folder) {
  const project = path.join(folder, '.claude', 'projects', '-example');
  fs.mkdirSync(project, { recursive: true });
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < 200; i++) {
    const sessionId = 'offline-' + i;
    const rows = Array.from({ length: 30 }, (_, j) => {
      const id = i + '-' + j;
      return JSON.stringify({
        type: 'assistant', sessionId, requestId: 'req-' + id, uuid: 'id-' + id, cwd: '/example',
        timestamp: new Date(now.getTime() - (j % 3) * 86400000).toISOString(),
        message: { id: 'msg-' + id, role: 'assistant', type: 'message', model: 'claude-sonnet-4-5',
          usage: { input_tokens: 20, output_tokens: 5, cache_read_input_tokens: 2, cache_creation_input_tokens: 3 } }
      });
    });
    fs.writeFileSync(path.join(project, sessionId + '.jsonl'), rows.join('\n') + '\n', { flag: 'wx' });
  }
  const spawn = args => execFileSync(binary, args, {
    cwd: folder, encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 ** 2,
    env: { HOME: folder, USERPROFILE: folder, TZ: 'UTC', PATH: process.env.PATH,
      TMPDIR: folder, TMP: folder, TEMP: folder, SystemRoot: process.env.SystemRoot,
      XDG_DATA_HOME: folder, XDG_CONFIG_HOME: folder, XDG_CACHE_HOME: folder }
  });
  const timings = [];
  let reports;
  for (let pass = 0; pass < 4; pass++) {
    const start = performance.now();
    spawn(['--version']);
    const startupMs = performance.now() - start;
    const scanMs = [];
    reports = [['--today'], ['--month'], ['--since', '2000-01-01']].map(flags => {
      const before = performance.now();
      const data = spawn(['--offline', '--home', folder, '--json', '--group-by', 'client,session,model', '--client', 'claude', ...flags]);
      scanMs.push(performance.now() - before);
      const rows = JSON.parse(data).entries;
      if (rows.length !== 200 || rows.some(row => !/^offline-\d+$/.test(row.sessionId))) throw new Error('Unexpected offline fixture');
      return data;
    });
    timings.push({ startupMs, scanMs });
  }
  return { reports, timings };
}

module.exports = { scanReports };
