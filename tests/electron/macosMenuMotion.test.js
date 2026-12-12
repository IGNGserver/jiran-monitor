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
  const win = { level: 101, parentWindow: { level: 101 }, isVisible: true, contentView: view,
    mouseLocationOutsideOfEventStream: { x: 100, y: 50 } };
  const identity = x => x;
  const set = (target, selector, value) => { target[selector] = value; };
  const get = (target, key) => target?.[key];
  const animate = createMenuMotion({
    NSPoint: 'point', selector: identity, objcGetClass: identity, sendPtr: get, sendPtrStr: (_, __, text) => text,
    sendBool: get, sendBoolPtr: v => v.glass, sendUint64: get, sendVoid() {},
    sendVoidDouble: set, sendVoidPtr: set, sendVoidBool: set,
    contentBounds: () => ({ size: { width: 200, height: 100 } }),
    optionalObjcFunc: (_, result) => {
      if (result === 'point') return get;
      if (result === 'void') return (target, method, animation) => animations.push({ target, method, animation });
      return (cls, method, value) => cls === 'NSNumber' ? value : { path: value };
    }
  });
  for (const change of [{ level: 0 }, { parentWindow: null }, { isVisible: false },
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

test('a partially opened menu returns to its source without changing native corners or replaying the reveal', () => {
  const labels = { opacity: .45 };
  const layer = {
    anchorPoint: { x: 0, y: 0 }, position: { x: 20, y: 40 },
    presentationLayer: { position: { x: 35, y: 30 }, 'transform.scale.x': .71 }
  };
  const view = { contentView: { layer: labels } };
  const parent = { level: 101 };
  const win = { level: 101, parentWindow: parent, contentView: view, isVisible: true };
  const animations = new Map();
  const identity = value => value;
  const get = (target, method) => method === 'retain' ? target : target[method];
  const set = (target, method, value) => {
    if (target === 'CATransaction') return;
    if (method === 'removeAnimationForKey:') target.animations?.delete(value);
    else target[method] = value;
  };
  let fade;
  let returned = 0;
  let removed = 0;
  layer.animations = animations;
  const animate = createMenuMotion({
    NSPoint: 'point', selector: identity, objcGetClass: identity, sendPtr: get,
    sendPtrStr: (_, __, text) => text, sendBool: get, sendBoolPtr: v => v === view, sendUint64: get,
    sendVoidDouble: set, sendVoidPtr: set, sendVoidBool: set, sendDouble: identity,
    sendVoid(target, method) {
      if (target === win && method === 'displayIfNeeded') view.layer = layer;
    },
    contentBounds: () => ({ size: { width: 200, height: 100 } }),
    optionalObjcFunc: (_, result, args) => {
      if (result === 'point') return args.length === 2 ? get : (target, method, point) => point;
      if (result === 'void') return (target, method, animation, key) => {
        (target.animations ??= new Map()).set(key, animation);
      };
      return (target, method, value) => {
        if (method === 'valueForKeyPath:') return target[value];
        return target === 'NSNumber' ? value : {};
      };
    },
    watchFade(window, fn) {
      assert.equal(window, parent);
      fade = fn;
      return () => { removed++; };
    }
  });
  const restore = animate(win, { x: 50, y: 90 }, null, () => returned++);
  const value = (path, field) => animations.get('jiran.menu.' + path)[field];
  assert.equal(value('transform.scale', 'setToValue:'), 1);
  fade();
  assert.equal(returned, 1);
  assert.equal(value('transform.scale', 'setFromValue:'), .71);
  assert.equal(value('position.x', 'setFromValue:'), 15);
  assert.equal(value('position.y', 'setFromValue:'), -10);
  const end = value('transform.scale', 'setToValue:');
  assert.ok(end > 0 && end < .71);
  assert.equal(value('position.x', 'setToValue:') + end * 100, 50);
  assert.equal(value('position.y', 'setToValue:') + end * 50, 90);
  assert.equal(labels.animations.get('jiran.menu.opacity')['setToValue:'], 0);
  assert.equal(view['setCornerRadius:'], undefined);
  restore();
  restore();
  assert.equal(removed, 1);
  assert.equal(animations.size + labels.animations.size, 0);
});
