'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');

function workspacePath(app) {
  return path.join(app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../..', 'build'),
    'native', 'winui', 'Jiran.Mica.exe');
}

// One child and one controller per window. No listening socket or arbitrary
// Electron method dispatch. Reject messages from a retiring renderer.
function startWinUI(win, { executable, bounds, fallback, launch = spawn, toDips = rect => rect }) {
  const child = launch(executable, [], { stdio: ['pipe', 'pipe', 'ignore'] });
  let active = true;
  let ready = false;
  let wanted = false;
  let visible = false;
  let blocked = false;
  let latestPage;
  const timer = setTimeout(fail, 15000);
  const input = readline.createInterface({ input: child.stdout });
  function stop() {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    input.close();
    child.stdin.end();
    const kill = setTimeout(() => child.kill(), 2000);
    kill.unref();
    child.once('exit', () => clearTimeout(kill));
  }
  function fail() {
    if (!active) return;
    stop();
    if (!win.isDestroyed()) fallback();
  }
  function send(message) {
    if (!active) return;
    if (blocked && message.type === 'page') {
      latestPage = message;
      return;
    }
    if (message.type === 'page') latestPage = null;
    blocked = !child.stdin.write(JSON.stringify(message) + '\n');
  }
  child.stdin.on('drain', () => {
    blocked = false;
    const page = latestPage;
    latestPage = null;
    if (page) send(page);
  });
  for (const stream of [child, child.stdin, child.stdout]) stream.on('error', fail);
  child.once('exit', fail);
  win.once('closed', stop);
  win.webContents.once('render-process-gone', fail);
  input.on('line', line => {
    if (!active || win.isDestroyed()) return;
    let message;
    try { message = JSON.parse(line); } catch { return fail(); }
    switch (message?.type) {
      case 'ready':
        if (ready) return;
        ready = true;
        clearTimeout(timer);
        if (wanted) send({ type: 'show' });
        break;
      case 'error': fail(); break;
      case 'shown':
        if (!wanted || !ready || visible) return;
        visible = true;
        win.emit('show');
        break;
      case 'minimized': visible = false; break;
      case 'close': win.close(); break;
      case 'bounds': {
        const { x, y, width, height } = message;
        if ([x, y, width, height].every(Number.isInteger) && width >= 900 && height >= 600) {
          win.setBounds(toDips({ x, y, width, height }));
        }
        break;
      }
      case 'command':
      case 'dialogResult':
        if (ready) win.webContents.send('winui:event', message);
        break;
    }
  });
  send({ type: 'init', ...bounds });
  return {
    get visible() { return visible; },
    show() {
      wanted = true;
      if (ready) send({ type: 'show' });
    },
    hide() {
      wanted = visible = false;
      send({ type: 'hide' });
      win.emit('hide');
    },
    publish(frame) {
      if (frame?.type === 'error') fail();
      if (['page', 'dialog', 'toast'].includes(frame?.type)) send(frame);
    }
  };
}

module.exports = { workspacePath, startWinUI };
