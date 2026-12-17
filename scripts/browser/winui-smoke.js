'use strict';

const { spawn, execFileSync } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { fixture } = require('../../tests/helpers/winuiFixture');

async function smoke(exe) {
  const { page, state } = fixture('zh-CN');
  const device = state.stats.devices[0];
  const period = device.periods.today = {
    totalTokens: 660000, costUsd: 5, outputTokens: 200000, cacheReadTokens: 260000,
    clients: { antigravity: 420000, codex: 240000 }, clientCosts: { antigravity: 4, codex: 1 },
    clientModels: { antigravity: { 'gemini-4-neon-r': 320000, 'gemini-4-neon': 100000 }, codex: { 'gpt-6.3-astra': 240000 } },
    clientModelCosts: { antigravity: { 'gemini-4-neon-r': 4, 'gemini-4-neon': 0 } }
  };
  device.clientStatus = { antigravity: 'active', codex: 'active' };
  const child = spawn(exe);
  const timer = setTimeout(() => child.kill(), 60000);
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  const send = frame => child.stdin.write(JSON.stringify(frame) + '\n');
  child.stderr.pipe(process.stderr);
  let shown = 0;
  let toggled = false;
  const capture = async (id, expected, reading) => {
    await delay(800);
    if (!process.env.WINUI_SCREENSHOTS) return;
    const dest = path.resolve(process.env.WINUI_SCREENSHOTS);
    fs.mkdirSync(dest, { recursive: true });
    execFileSync('powershell.exe', ['-NoProfile', '-File', path.resolve(__dirname, 'winui-window.ps1'),
      child.pid, path.join(dest, id + '.png'), expected, ...(reading ? [reading] : [])], { stdio: 'inherit', timeout: 10000 });
  };
  send({ type: 'init', width: 1180, height: 780 });
  const overview = page('overview');
  send(overview);
  try {
    for await (const line of readline.createInterface({ input: child.stdout })) {
      const message = JSON.parse(line);
      console.log('WinUI', message.type);
      if (message.type === 'command' && message.view === 'settings'
          && message.key === JSON.stringify(['changeSetting', 'startAtLogin']) && message.value === true) toggled = true;
      if (message.type === 'error') throw Error(message.reason || 'WinUI initialization failed');
      if (message.type === 'ready') send({ type: 'show' });
      if (message.type !== 'shown') continue;
      if (++shown === 2) {
        child.stdin.end();
        continue;
      }
      await capture('overview', overview.title, overview.cards[1].rows[0].title);
      for (const [view, prefs] of [
        ['usage', { usageTab: 'models', selectedModelId: 'gpt-5.4' }],
        ['trends', { theme: 'dark' }], ['devices', { selectedDeviceId: 'demo0' }],
        ['limits', {}], ['settings', { theme: 'light' }]
      ]) {
        console.log('Rendering', view);
        const frame = page(view, prefs);
        send(frame);
        await capture(view, frame.title, frame.cards[0].rows?.[0].title);
        if (view === 'devices' && process.env.WINUI_SCREENSHOTS) {
          period.clientModels.antigravity = { 'gemini-4-neon-r': 100000, 'gemini-4-neon': 320000 };
          send({ ...page('devices'), quiet: true });
          await capture('devices-refreshed', frame.title);
        }
      }
      send({ type: 'hide' });
      send({ type: 'show' });
    }
    assert.equal(await exit, 0);
    assert.equal(shown, 2);
    if (process.env.WINUI_SCREENSHOTS) assert.equal(toggled, true, 'native switch command');
  } finally { child.kill(); }
}

smoke(process.argv[2] || path.resolve('build/native/winui/Jiran.Mica.exe')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
