'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const assert = require('node:assert/strict');

async function smoke(exe) {
  const child = spawn(exe, [], { windowsHide: true });
  const timer = setTimeout(() => child.kill(), 30000);
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  const send = frame => child.stdin.write(JSON.stringify(frame) + '\n');
  child.stderr.pipe(process.stderr);
  let shown = 0;
  send({ type: 'init', width: 1180, height: 780 });
  send({ type: 'page', brand: 'Jiran', title: 'Overview', view: 'overview',
    nav: [{ value: 'overview', title: 'Overview' }], cards: [{ title: 'Activity', rows: [{ title: 'Test' }] }] });
  for await (const line of readline.createInterface({ input: child.stdout })) {
    const message = JSON.parse(line);
    if (message.type === 'error') throw Error(message.reason || 'WinUI initialization failed');
    if (message.type === 'ready') send({ type: 'show' });
    if (message.type === 'shown') {
      if (++shown === 2) child.stdin.end();
      else {
        send({ type: 'hide' });
        send({ type: 'show' });
      }
    }
  }
  assert.equal(await exit, 0);
  assert.equal(shown, 2);
}

smoke(process.argv[2] || path.resolve('build/native/winui/Jiran.Mica.exe')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
