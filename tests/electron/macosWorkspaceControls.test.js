'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { syncWorkspaceControls } = require('../../src/electron/macosWorkspaceControls');

const win = { isDestroyed: () => false, getNativeWindowHandle: () => assert.fail('must reject before native attachment') };
const frame = { id: 1, x: 3, y: 100, width: 300, height: 30, top: 100, bottom: 130 };
const item = { id: 1, kind: 'search', label: 'Search' };

test('workspace controls reject mismatched identities, orphan moves and secure field prefill', () => {
  for (const request of [
    { frames: [frame] },
    { frames: [frame], items: [{ ...item, id: 2 }] },
    { frames: [frame, frame], items: [item, item] },
    { frames: [frame], items: [{ ...item, kind: 'secure', value: 'fixture' }] }
  ]) assert.equal(syncWorkspaceControls(win, request, 1), false);
});

test('workspace rejects invalid popup selections and ambiguous confirmation states before mounting', () => {
  for (const spec of [
    { kind: 'popup', options: ['one'], selected: 1 },
    { kind: 'popup', options: ['one', 'two'], selected: 0.5 },
    { kind: 'popup', options: [null], selected: 0 },
    { kind: 'popup', options: Array(513).fill('title'), selected: 0 },
    { kind: 'deviceMenu', options: ['Rename'] },
    { kind: 'deviceMenu', options: ['Rename', 'Delete'], label: '' },
    { kind: 'deviceMenu', options: ['Rename', null] },
    { kind: 'deviceMenu', options: ['Rename', 'Delete'], deviceId: 'hidden' },
    { kind: 'deviceMenu', options: ['Rename', 'Delete', 'Other'] },
    { kind: 'check', checked: 'false' },
    { kind: 'check' }
  ]) assert.equal(syncWorkspaceControls(win, { frames: [frame], items: [{ ...item, ...spec }] }, 1), false);
});

test('workspace clip cannot exceed its source or overlap a negative screen coordinate', () => {
  for (const patch of [{ x: NaN }, { y: -10, top: -1 }, { bottom: 140 }, { top: 80 },
    { width: 0 }, { height: Infinity }, { bottom: 100 }, { id: -1 }]) {
    assert.equal(syncWorkspaceControls(win, { frames: [{ ...frame, ...patch }], items: [item] }, 1), false);
  }
});
