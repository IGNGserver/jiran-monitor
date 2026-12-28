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

function validMembership(sections) {
  if (!Array.isArray(sections) || !sections.length || sections.length > 5) return false;
  const text = value => typeof value === 'string' && value.length <= 8192;
  const row = item => text(item?.title) && text(item.value) && (item.sub == null || text(item.sub))
    && (item.verdict == null || text(item.verdict));
  let next = 0;
  for (const section of sections) {
    if (!text(section?.title) || !text(section.note) || (section.hint != null && !text(section.hint))
      || !Array.isArray(section.metrics) || section.metrics.length > 4 || !section.metrics.every(row)
      || !Array.isArray(section.rows) || !section.rows.every(row)
      || !Array.isArray(section.fields) || section.fields.length > 4
      || !Array.isArray(section.buttons) || section.buttons.length > 3) return false;
    const result = section.result;
    if (result != null && (!text(result.title) || !text(result.context) || !text(result.detail)
      || !text(result.score) || !/^[0-6]\/6$/.test(result.score) || !['ok', 'warn', 'neutral'].includes(result.tone)
      || !Array.isArray(result.subjects) || result.subjects.length !== 3 || !result.subjects.every(row))) return false;
    for (const field of section.fields) {
      if (!text(field?.title) || field.action !== next || !Array.isArray(field.options)
        || !field.options.every(text) || !Number.isInteger(field.selected)
        || field.selected < 0 || field.selected >= field.options.length) return false;
      next += field.options.length;
    }
    for (const button of section.buttons) {
      if (!text(button?.title) || button.action !== next || typeof button.primary !== 'boolean') return false;
      next++;
    }
  }
  return next <= 255;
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
  const { x, y, width, height, gutter, model, membership, dark, reduce, revision, initialOffset = 0 } = request;
  const validDocument = membership !== undefined
    ? model === undefined && height >= 180 && validMembership(membership)
    : Array.isArray(model?.weekdays) && model.weekdays.length === 7 &&
      Number.isInteger(model.start) && model.start >= 0 && model.start <= 6 &&
      Array.isArray(model.days) && model.days.length <= 14 && Array.isArray(model.heat) && model.heat.length <= 90;
  if (![x, y, width, height, gutter, initialOffset].every(n => Number.isFinite(n) && n >= 0 && n <= 65536) ||
    width < 320 || height < 1 || gutter > width / 3 || !Number.isFinite(zoom) || zoom < 0.25 || zoom > 5 ||
    !Number.isSafeInteger(revision) || !validDocument) {
    clearMacosOverview(win);
    return false;
  }
  const api = load();
  if (!api) return false;
  const handle = win.getNativeWindowHandle().readBigUInt64LE();
  // AppKit delivers actions after its tracking loop. A geometry update of
  // the same membership document must not invalidate a queued selection.
  const owner = owners.get(win);
  const id = membership && owner?.membershipRevision === revision
    ? owner.id : (sequence = (sequence % 2147483647) + 1);
  let json;
  try {
    json = JSON.stringify({ x, y, width, height, gutter, zoom, model, membership, dark, reduce, initialOffset, revision: id,
      revealMemberResult: Boolean(request.revealMemberResult === true && membership?.[0]?.result),
      activityExpanded: request.activityExpanded === true, calendarExpanded: request.calendarExpanded === true });
  } catch {
    clearMacosOverview(win);
    return false;
  }
  if (json.length > 512 * 1024 || !api.sync(handle, json, api.notify)) {
    clearMacosOverview(win);
    return false;
  }
  api.actions.delete(owner?.id);
  owners.set(win, { handle, id, membershipRevision: membership ? revision : undefined });
  api.actions.set(id, index => {
    if (!win.isDestroyed()) send(revision, index);
  });
  return true;
}
module.exports = { loadOverviewLibrary: load, clearMacosOverview, syncMacosOverview };
