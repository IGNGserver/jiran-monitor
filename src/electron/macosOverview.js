'use strict';
const path = require('node:path');
const owners = new WeakMap();
let library;
let sequence = 0;

function load() {
  if (library !== undefined) return library;
  const koffi = require('koffi');
  const dir = require('electron').app.isPackaged
    ? path.resolve(process.resourcesPath, '../Frameworks') : path.resolve(__dirname, '../../build/native');
  try {
    const menu = koffi.load(path.join(dir, 'JiranMenu.dylib'));
    const dylib = koffi.load(path.join(dir, 'JiranOverview.dylib'));
    const callback = koffi.pointer(koffi.proto('void OverviewAction(int32_t, int32_t)'));
    const suspend = dylib.func('double JiranOverviewSuspendWithDetails(uintptr_t view, _Out_ bool *activity, _Out_ bool *calendar)');
    const sync = dylib.func('JiranOverviewSync', 'bool', ['uintptr_t', 'str', callback]);
    // Never enter Electron from an AppKit tracking loop. One callback for
    // the library lifetime, with no native reference to a destroyed window.
    const actions = new Map();
    const notify = koffi.register((id, index) => {
      setImmediate(() => actions.get(id)?.(index));
    }, callback);
    library = { menu, dylib, sync, suspend, notify, actions };
  } catch (error) {
    console.warn('Native overview unavailable', error.message);
    library = null;
  }
  return library;
}

function clearMacosOverview(win) {
  const owner = owners.get(win);
  if (!owner) return;
  library.actions.delete(owner.id);
  owners.delete(win);
  if (!win.isDestroyed()) library.sync(owner.handle, null, library.notify);
}

function syncMacosOverview(win, request, zoom, send) {
  if (!request || win.isDestroyed()) {
    clearMacosOverview(win);
    return false;
  }
  if (request.suspend === true) {
    const owner = owners.get(win);
    if (!owner) return false;
    library.actions.delete(owner.id);
    const activity = [false], calendar = [false];
    const offset = library.suspend(owner.handle, activity, calendar);
    return offset < 0 ? false : { offset, activityExpanded: activity[0], calendarExpanded: calendar[0] };
  }
  const { x, y, width, height, gutter, model, dark, reduce, revision, initialOffset = 0 } = request;
  if (![x, y, width, height, gutter, initialOffset].every(n => Number.isFinite(n) && n >= 0 && n <= 65536) ||
    width < 320 || height < 1 || gutter > width / 3 || !Number.isFinite(zoom) || zoom < 0.25 || zoom > 5 ||
    !Number.isSafeInteger(revision) || !Array.isArray(model?.weekdays) || model.weekdays.length !== 7 ||
    !Number.isInteger(model.start) || model.start < 0 || model.start > 6 ||
    !Array.isArray(model.days) || model.days.length > 14 || !Array.isArray(model.heat) || model.heat.length > 90) {
    clearMacosOverview(win);
    return false;
  }
  const api = load();
  if (!api) return false;
  const handle = win.getNativeWindowHandle().readBigUInt64LE();
  const id = sequence = (sequence % 2147483647) + 1;
  let json;
  try {
    json = JSON.stringify({ x, y, width, height, gutter, zoom, model, dark, reduce, initialOffset, revision: id,
      activityExpanded: request.activityExpanded === true, calendarExpanded: request.calendarExpanded === true });
  } catch {
    clearMacosOverview(win);
    return false;
  }
  if (json.length > 512 * 1024 || !api.sync(handle, json, api.notify)) {
    clearMacosOverview(win);
    return false;
  }
  api.actions.delete(owners.get(win)?.id);
  owners.set(win, { handle, id });
  api.actions.set(id, index => {
    if (!win.isDestroyed()) send(revision, index);
  });
  return true;
}
module.exports = { loadOverviewLibrary: load, clearMacosOverview, syncMacosOverview };
