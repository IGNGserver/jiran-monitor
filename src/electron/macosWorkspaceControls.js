'use strict';

const { loadOverviewLibrary } = require('./macosOverview');
const windows = new WeakMap();
const listeners = new Map();
let api;
let sequence = 0;

function load() {
  if (api !== undefined) return api;
  try {
    const { dylib } = loadOverviewLibrary();
    const koffi = require('koffi');
    const callback = koffi.pointer(koffi.proto('void WorkspaceAction(int32_t, int32_t, const char *, const char *)'));
    const sync = dylib.func('JiranWorkspaceSync', 'bool', ['uintptr_t', 'str', callback]);
    const notify = koffi.register((owner, id, type, value) => {
      setImmediate(() => listeners.get(owner)?.(id, type, value));
    }, callback);
    api = { sync, notify };
  } catch {
    api = null;
  }
  return api;
}

function validFrame(frame) {
  return Number.isSafeInteger(frame?.id) && frame.id > 0 && frame.id <= 2147483647
    && ['x', 'y', 'width', 'height', 'top', 'bottom'].every(key => Number.isFinite(frame[key]) && Math.abs(frame[key]) <= 65536)
    && frame.width > 0 && frame.height > 0 && frame.top >= Math.max(0, frame.y)
    && frame.bottom > frame.top && frame.bottom <= frame.y + frame.height + 0.001;
}

function validItem(item, id) {
  if (item?.id !== id) return false;
  if (item.kind === 'secure') return !Object.hasOwn(item, 'value');
  if (item.kind === 'check') return typeof item.checked === 'boolean';
  if (item.kind === 'deviceMenu') {
    return typeof item.label === 'string' && item.label.trim().length > 0 && item.label.length <= 512
      && Array.isArray(item.options) && item.options.length === 2
      && item.options.every(title => typeof title === 'string' && title.trim().length > 0 && title.length <= 128)
      && Object.keys(item).every(key => ['id', 'kind', 'label', 'options'].includes(key));
  }
  if (item.kind === 'popup') {
    return Array.isArray(item.options) && item.options.length <= 512
      && item.options.every(title => typeof title === 'string' && title.length <= 512)
      && Number.isInteger(item.selected) && item.selected >= 0 && item.selected < item.options.length;
  }
  return ['search', 'text', 'number', 'button', 'table'].includes(item.kind);
}

function clearWorkspaceControls(win) {
  const state = windows.get(win);
  if (!state) return;
  listeners.delete(state.owner);
  windows.delete(win);
  if (!win.isDestroyed()) api.sync(state.handle, null, api.notify);
}

function syncWorkspaceControls(win, request, zoom, send) {
  const fail = () => { clearWorkspaceControls(win); return false; };
  if (!request || win.isDestroyed() || !Number.isFinite(zoom) || zoom < 0.25 || zoom > 5) return fail();
  const { frames, items, dark } = request;
  if (!Array.isArray(frames) || !frames.length || frames.length > 64 || !frames.every(validFrame)
    || new Set(frames.map(f => f.id)).size !== frames.length) return fail();
  const old = windows.get(win);
  if (items == null) {
    if (!old || frames.some(frame => !old.ids.has(frame.id))) return fail();
  } else if (!Array.isArray(items) || items.length !== frames.length ||
    !items.every((item, i) => validItem(item, frames[i].id))) {
    return fail();
  }
  if (!load()) return fail();
  const state = old || { owner: ++sequence, handle: win.getNativeWindowHandle().readBigUInt64LE() };
  // Register first so even a partially constructed native tree gets torn down.
  windows.set(win, state);
  state.ids = new Set(frames.map(frame => frame.id));
  try {
    const json = JSON.stringify({ owner: state.owner, frames, items, zoom, dark: !!dark });
    if (json.length > 1024 * 1024 || !api.sync(state.handle, json, api.notify)) return fail();
  } catch {
    return fail();
  }
  listeners.set(state.owner, (id, type, value) => {
    if (!win.isDestroyed() && state.ids.has(id)) send(id, type, value);
  });
  return true;
}
module.exports = { clearWorkspaceControls, syncWorkspaceControls };
