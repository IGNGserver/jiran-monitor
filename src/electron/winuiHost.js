'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');

function workspacePath(app) {
  return path.join(app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../..', 'build'),
    'native', 'winui', 'Jiran.Mica.exe');
}

function isValidRect(rect) {
  return Boolean(
    rect
    && [rect.x, rect.y, rect.width, rect.height].every(Number.isInteger)
    && rect.width > 0
    && rect.height > 0
  );
}

// One child and one controller per window. No listening socket or arbitrary
// Electron method dispatch. Reject messages from a retiring renderer.
function startWinUI(win, {
  executable,
  bounds,
  maximized = false,
  entering = false,
  resolvedTheme,
  scrollTop = 0,
  focusSurface = false,
  fallback,
  launch = spawn,
  toDips = rect => rect,
  onBounds
}) {
  const child = launch(executable, [], { stdio: ['pipe', 'pipe', 'ignore'] });
  let active = true;
  let ready = false;
  let wanted = false;
  let visible = false;
  let isMaximized = Boolean(maximized);
  let leaving = false;
  let blocked = false;
  let latestPage;
  let latestPhysicalBounds = isValidRect(bounds)
    ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    : null;
  let latestDipBounds = latestPhysicalBounds ? toDips(latestPhysicalBounds) : null;
  const transitionResolvers = [];
  const timer = setTimeout(fail, 15000);
  const input = readline.createInterface({ input: child.stdout });
  function flushTransitionResolvers(view = undefined) {
    while (transitionResolvers.length > 0) {
      const resolve = transitionResolvers.shift();
      resolve(view);
    }
  }
  function stop() {
    if (!active) return;
    active = false;
    flushTransitionResolvers();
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
        if (typeof message.maximized === 'boolean') isMaximized = message.maximized;
        const { x, y, width, height } = message;
        if ([x, y, width, height].every(Number.isInteger) && width > 0 && height > 0) {
          const dips = toDips({ x, y, width, height });
          if (dips && Number.isFinite(dips.width) && Number.isFinite(dips.height)
            && dips.width >= 300 && dips.height >= 200) {
            latestPhysicalBounds = { x, y, width, height };
            latestDipBounds = {
              x: Math.round(dips.x),
              y: Math.round(dips.y),
              width: Math.round(dips.width),
              height: Math.round(dips.height)
            };
            if (!isMaximized) {
              if (typeof onBounds === 'function') onBounds({ ...latestDipBounds });
              else if (typeof win.setBounds === 'function') win.setBounds({ ...latestDipBounds });
            }
          }
        }
        break;
      }
      case 'transitionAck':
        flushTransitionResolvers({
          scrollTop: Math.min(1_000_000, Math.max(0, Math.round(Number(message.scrollTop) || 0))),
          focusSurface: message.focusSurface === true
        });
        break;
      case 'command':
        if (ready && !leaving) win.webContents.send('winui:event', message);
        break;
      case 'dialogResult':
        if (ready) win.webContents.send('winui:event', message);
        break;
    }
  });
  send({
    type: 'init',
    ...bounds,
    ...(maximized ? { maximized: true } : {}),
    ...(entering ? { entering: true } : {}),
    ...(resolvedTheme === 'light' || resolvedTheme === 'dark' ? { resolvedTheme } : {}),
    ...(scrollTop > 0 ? { scrollTop } : {}),
    ...(focusSurface ? { focusSurface: true } : {})
  });
  return {
    get visible() { return visible; },
    get maximized() { return isMaximized; },
    windowState() {
      return {
        bounds: latestDipBounds ? { ...latestDipBounds } : null,
        physicalBounds: latestPhysicalBounds ? { ...latestPhysicalBounds } : null,
        maximized: isMaximized
      };
    },
    show() {
      wanted = true;
      if (ready) send({ type: 'show' });
    },
    hide() {
      wanted = visible = false;
      send({ type: 'hide' });
      win.emit('hide');
    },
    setTransition(state) {
      if (!['leaving', 'cancel', 'reveal'].includes(state)) return Promise.resolve();
      if (state === 'leaving') {
        leaving = true;
        if (!active || !ready) return Promise.resolve();
        return new Promise(resolve => {
          let settled = false;
          const finish = (view) => {
            if (settled) return;
            settled = true;
            clearTimeout(ackTimer);
            resolve(view);
          };
          const ackTimer = setTimeout(finish, 250);
          ackTimer.unref?.();
          transitionResolvers.push(finish);
          send({ type: 'transition', state: 'leaving' });
        });
      }
      leaving = false;
      flushTransitionResolvers();
      if (active) send({ type: 'transition', state });
      return Promise.resolve();
    },
    publish(frame) {
      if (frame?.type === 'error') fail();
      if (['page', 'dialog', 'toast'].includes(frame?.type)) send(frame);
    }
  };
}

module.exports = { workspacePath, startWinUI };
