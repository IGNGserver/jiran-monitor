'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { menuOrigin, createMenuMotion } = require('../../src/electron/macosMenuMotion');

test('menu scaling stays anchored to the press or the top edge for keyboard navigation', () => {
  const size = { width: 180, height: 80 };
  const anchor = { x: .5, y: .5 };
  assert.deepEqual(menuOrigin(size, { x: 150, y: 70 }, anchor, false), { x: 60, y: 30 });
  assert.deepEqual(menuOrigin(size, { x: 150, y: 70 }, anchor, true), { x: 60, y: -30 });
  assert.deepEqual(menuOrigin(size, { x: 600, y: -500 }, anchor, true), { x: 0, y: -40 });
  assert.deepEqual(menuOrigin(size, { x: -2, y: 83 }, anchor, false), { x: -90, y: 40 });
});

test('only a visible popup glass layer gets temporary motion, with no window or hit target changes', () => {
  const animations = [];
  const layer = { anchorPoint: { x: .5, y: .5 } };
  const view = { layer, glass: true };
  const win = { level: 101, parentWindow: { level: 101 }, occlusionState: 2, contentView: view,
    mouseLocationOutsideOfEventStream: { x: 100, y: 50 } };
  const identity = x => x;
  const set = (target, selector, value) => { target[selector] = value; };
  const get = (target, key) => target?.[key];
  const animate = createMenuMotion({
    NSPoint: 'point', selector: identity, objcGetClass: identity, sendPtr: get, sendPtrStr: (_, __, text) => text,
    sendBool: () => false, sendBoolPtr: v => v.glass, sendUint64: get,
    sendVoidDouble: set, sendVoidPtr: set, sendVoidBool: set,
    contentBounds: () => ({ size: { width: 200, height: 100 } }),
    optionalObjcFunc: (_, result) => {
      if (result === 'point') return get;
      if (result === 'void') return (target, method, animation) => animations.push({ target, method, animation });
      return (cls, method, value) => cls === 'NSNumber' ? value : { path: value };
    }
  });
  for (const change of [{ level: 0 }, { parentWindow: null }, { occlusionState: 0 },
    { contentView: { glass: false } }, { contentView: { glass: true } }]) {
    assert.equal(animate({ ...win, ...change }), false);
  }
  assert.equal(animations.length, 0);
  assert.ok(animate(win));
  assert.ok(animations.every(a => a.target === layer && a.method === 'addAnimation:forKey:'));
  assert.deepEqual(animations.map(({ animation: a }) => [a.path, a['setToValue:']]),
    [['transform.scale', 1], ['position.x', 0], ['position.y', 0], ['opacity', 1]]);
  assert.ok(animations[0].animation['setFromValue:'] < 1);
});
