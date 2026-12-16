'use strict';

// Seed a disposable loopback Hub for the simulator. The test target alone
// embeds the generated port and one-run secret, never the app or extension.
const { randomUUID } = require('node:crypto');
const { writeFileSync } = require('node:fs');
const { createHub } = require('../src/hub/server');
const { MemoryRepository } = require('../tests/hub/memory-repository');

async function start() {
  const secret = randomUUID();
  const hub = createHub({ host: '127.0.0.1', port: 0, secret, repository: new MemoryRepository() });
  await hub.start();
  const updatedAt = new Date().toISOString();
  const period = {
    totalTokens: 321, clients: { codex: 321 }, models: { example: 321 },
    sessions: { sample: { sessionId: 'sample', client: 'codex', totalTokens: 321, lastUsedAt: updatedAt } }
  };
  await hub.ingest({ deviceId: 'test-mac', updatedAt, today: period, month: period, allTime: period });
  writeFileSync(process.argv[2], JSON.stringify({ port: hub.server.address().port, secret }), { mode: 0o600, flag: 'wx' });
  process.once('SIGTERM', async () => { await hub.stop(); process.exit(0); });
}

start().catch((error) => { console.error(error); process.exit(1); });
