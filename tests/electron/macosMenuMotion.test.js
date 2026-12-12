'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { menuOrigin, createMenuMotion } = require('../../src/electron/macosMenuMotion');

test('the date surface grows from the calendar button and returns there on early dismissal', () => {
  const layer = {
    anchorPoint: { x: 0, y: 0 }, position: { x: 40, y: 40 },
    presentationLayer: { position: { x: 180, y: 132 }, 'transform.scale.x': .6, 'transform.scale.y': .8, opacity: .9 }
  };
  let panelX = 600;
  const surface = { layer };
  const form = { window: {}, layer: { opacity: .3 } };
  const source = { window: {} };
  const identity = x => x;
  const animations = new Map();
  const set = (obj, key, value) => {
    if (key === 'removeAnimationForKey:') animations.delete(value);
    else if (obj !== 'CATransaction') obj[key] = value;
  };
  const motion = createMenuMotion({
    selector: identity, objcGetClass: identity, NSPoint: 'point', sendPtrStr: (_, __, s) => s,
    sendPtr: (o, key) => key === 'retain' ? o : o[key], sendDouble: identity, sendVoid() {},
    sendVoidDouble: set, sendVoidPtr: set, sendVoidBool: set,
    contentBounds: () => ({ size: { width: 358, height: 168 } }),
    optionalObjcFunc: (_, type) => {
      if (type === 'void') return (obj, method, value, key) => animations.set(key, value);
      if (type === 'point') return (obj, method, p) => {
        if (obj === surface) return { x: p.x - panelX, y: p.y - 200 };
        return p || obj[method];
      };
      return (obj, key, v) => key === 'valueForKeyPath:' ? obj[v] : obj === 'NSNumber' ? v : {};
    }
  });
  const anchor = { origin: { x: 920, y: 374 }, size: { width: 38, height: 38 } };
  const session = motion.popover(form, source, anchor, surface);
  const endpoints = path => {
    const anim = animations.get('jiran.popover.' + path);
    return [anim['setFromValue:'], anim['setToValue:']];
  };
  assert.deepEqual(endpoints('transform.scale.x'), [38 / 358, 1]);
  assert.deepEqual(endpoints('transform.scale.y'), [38 / 168, 1]);
  assert.deepEqual(endpoints('position.x'), [320, 0]);
  assert.deepEqual(endpoints('position.y'), [174, 0]);
  panelX -= 396; // Filter moved aside while the calendar opened.
  session.close();
  assert.deepEqual(endpoints('position.x'), [140, 716]);
  assert.deepEqual(endpoints('position.y'), [92, 174]);
  assert.deepEqual(endpoints('transform.scale.x'), [.6, 38 / 358]);
  const flight = animations.get('jiran.popover.position.x');
  assert.ok(flight['setDuration:'] >= .28);
  assert.equal(flight['setRemovedOnCompletion:'], false);
  session.restore();
  assert.equal(animations.size, 0);
});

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

test('spring reveal keeps text legible and an interrupted return restores the native rim', () => {
  const rim = { opacity: .64 };
  const mask = { cornerRadius: 31 };
  const labels = { opacity: .45, anchorPoint: { x: 0, y: 0 } };
  const layer = {
    anchorPoint: { x: 0, y: 0 }, position: { x: 20, y: 40 },
    presentationLayer: { position: { x: 35, y: 30 }, 'transform.scale.x': .71, 'transform.scale.y': .9 }
  };
  const view = { cornerRadius: 12, animator: {}, contentView: { layer: labels } };
  const parent = { level: 101 };
  const win = { level: 101, parentWindow: parent, contentView: view, isVisible: true };
  const animations = new Map();
  const identity = value => value;
  const get = (target, method) => {
    if (target === 'CAGradientLayer' && method === 'layer') return rim;
    if (target === 'CALayer' && method === 'layer') return mask;
    if (method === 'whiteColor') return { CGColor: 1 };
    if (method === 'filters') return target['setFilters:'];
    if (method === 'array') return [];
    if (method === 'currentContext') return {};
    return method === 'retain' ? target : target?.[method];
  };
  const set = (target, method, value) => {
    if (target === 'CATransaction') return;
    if (method === 'addObject:') return target.push(value);
    if (method === 'removeAnimationForKey:') target.animations?.delete(value);
    else target[method] = value;
  };
  let fade;
  let removed = 0;
  layer.animations = animations;
  const animate = createMenuMotion({
    NSPoint: 'point', selector: identity, objcGetClass: identity, sendPtr: get, sendVoidRect: set,
    sendPtrStr: (_, __, text) => text, sendBool: get, sendBoolPtr: v => v === view, sendUint64: get,
    sendVoidDouble: set, sendVoidPtr: set, sendVoidBool: set, sendDouble: (target, method) => method === 'doubleValue' ? target : target[method],
    sendVoid(target, method) {
      if (target === rim && method === 'removeFromSuperlayer') delete layer['addSublayer:'];
      if (target === win && method === 'displayIfNeeded') view.layer = layer;
    },
    contentBounds: () => ({ size: { width: 200, height: 100 } }),
    optionalObjcFunc: (_, result, args) => {
      if (result === 'point') return args.length === 2 ? get : (target, method, point) => point;
      if (args.at(-1) === 'float' && result === 'void') return set;
      if (result === 'void') return (target, method, animation, key) => {
        (target.animations ??= new Map()).set(key, animation);
      };
      return (target, method, value) => {
        if (method === 'colorWithAlphaComponent:') return { CGColor: value };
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
  const restore = animate(win, { x: 50, y: 90 });
  const value = (path, field) => animations.get('jiran.menu.' + path)[field];
  assert.equal(view['setCornerRadius:'], 50);
  assert.equal(view.animator['setCornerRadius:'], 15);
  assert.equal(layer['addSublayer:'], rim);
  assert.equal(rim['setMask:'], mask);
  assert.equal(rim['setColors:'][2], 0);
  assert.equal(mask.animations.get('jiran.menu.cornerRadius')['setToValue:'], view.animator['setCornerRadius:']);
  assert.equal(rim.animations.get('jiran.menu.opacity')['setToValue:'], 0);
  const focus = labels.animations.get('jiran.menu.filters.jiranFocus.inputRadius');
  assert.ok(focus['setFromValue:'] > 0);
  assert.equal(focus['setToValue:'], 0);
  assert.ok(labels['setFilters:']);
  const stiffness = axis => value('transform.scale.' + axis, 'setStiffness:');
  assert.ok(stiffness('y') > stiffness('x'));
  for (const axis of ['x', 'y']) {
    assert.equal(value('transform.scale.' + axis, 'setToValue:'), 1);
    assert.equal(value('position.' + axis, 'setStiffness:'), stiffness(axis));
    const damping = value('transform.scale.' + axis, 'setDamping:');
    assert.ok(damping > 0 && damping < 2 * Math.sqrt(stiffness(axis)));
    const scales = labels.animations.get('jiran.menu.transform.scale.' + axis)['setValues:'];
    assert.ok(scales[0] > 0 && scales[0] < 1);
    assert.equal(scales.at(-1), 1);
  }
  fade();
  assert.equal(mask.animations.get('jiran.menu.cornerRadius')['setFromValue:'], mask.cornerRadius);
  assert.equal(rim.animations.get('jiran.menu.opacity')['setFromValue:'], rim.opacity);
  assert.equal(value('transform.scale.x', 'setFromValue:'), .71);
  assert.equal(value('transform.scale.y', 'setFromValue:'), .9);
  assert.equal(value('position.x', 'setFromValue:'), 15);
  assert.equal(value('position.y', 'setFromValue:'), -10);
  const end = value('transform.scale.x', 'setToValue:');
  assert.ok(end > 0 && end < .71);
  assert.equal(value('position.x', 'setToValue:') + end * 100, 50);
  assert.equal(value('position.y', 'setToValue:') + value('transform.scale.y', 'setToValue:') * 50, 90);
  assert.equal(labels.animations.get('jiran.menu.opacity')['setToValue:'], 0);
  assert.equal(view.animator['setCornerRadius:'], 50);
  restore();
  assert.equal(view['setCornerRadius:'], 12);
  restore();
  assert.equal(removed, 1);
  assert.equal(animations.size + labels.animations.size + mask.animations.size + rim.animations.size, 0);
  assert.equal(layer['addSublayer:'], undefined);
  assert.equal(labels['setFilters:'], 0);

  const next = animate(win, { x: 50, y: 90 });
  const replacement = { count: 1 };
  labels['setFilters:'] = replacement;
  next();
  assert.equal(labels['setFilters:'], replacement);
});
