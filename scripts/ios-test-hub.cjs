'use strict';

// Seed a disposable loopback Hub for the simulator. The test target alone
// embeds the generated port and one-run secret, never the app or extension.
const { randomUUID } = require('node:crypto');
const { writeFileSync } = require('node:fs');
const { createHub } = require('../src/hub/server');
const { MemoryRepository } = require('../tests/hub/memory-repository');

async function start() {
  const secret = randomUUID();
  const repository = new MemoryRepository();
  const hub = createHub({ host: '127.0.0.1', port: 0, secret, repository, fleetTimeZone: 'UTC' });
  // The simulator checks that logout invalidates its session. Record this
  // final response so CI can detect a skipped test without parsing Xcode logs.
  let loggedOut = false;
  hub.server.on('request', (request, response) => {
    response.once('finish', () => {
      if (request.method === 'DELETE' && request.url === '/api/auth/session' && response.statusCode === 200) {
        loggedOut = true;
      }
      if (loggedOut && request.url === '/api/stats/summary' && response.statusCode === 401 && process.argv[3]) {
        writeFileSync(process.argv[3], 'passed\n');
      }
    });
  });
  await hub.start();
  // Non-billable sample rows let the UI tests open the actual editors without
  // contacting a provider. Keep these model IDs separate from the usage data.
  await repository.upsertPricing('Sample Model', {
    inputPricePerMillion: 1.25, outputPricePerMillion: 10,
    cacheReadPricePerMillion: 0.125, cacheWritePricePerMillion: 0.2
  }, 'manual');
  await hub.setSubscriptions([{
    id: 'plan', provider: 'codex', planName: 'Sample', currency: 'USD', amountMinor: 20000,
    interval: 'month', startDate: '2026-01-31', binding: { accountEmail: 'sample@example.org' }
  }], '');
  const updatedAt = new Date().toISOString();
  const period = {
    totalTokens: 321, clients: { codex: 321 }, models: { example: 321 },
    sessions: {
      sample: {
        sessionId: 'sample', client: 'codex', totalTokens: 321, lastUsedAt: updatedAt,
        projectId: 'demo', projectLabel: 'C++ Demo', models: { example: 321 }
      }
    },
    projects: { demo: { label: 'C++ Demo', tokens: 321, costUsd: 0, clients: { codex: 321 } } }
  };
  // Distinct daily readings let the UI test detect a lost chart selection.
  const daily = [93, 158, 111, 209, 264, 184, period.totalTokens].map((tokens, index, days) => {
    const date = new Date(updatedAt);
    date.setUTCDate(date.getUTCDate() + index + 1 - days.length);
    return { date: date.toISOString().slice(0, 10), tokens, cost: 0.25 };
  });
  const history = { daily, monthly: [], summary: {} };
  await hub.ingest({ history, deviceId: 'test-mac', updatedAt, today: period, month: period, allTime: period });
  writeFileSync(process.argv[2], JSON.stringify({ port: hub.server.address().port, secret }), { mode: 0o600, flag: 'wx' });
  process.once('SIGTERM', async () => { await hub.stop(); process.exit(0); });
}

start().catch((error) => { console.error(error); process.exit(1); });
