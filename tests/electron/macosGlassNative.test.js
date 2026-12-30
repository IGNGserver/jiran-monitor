'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { rangeAnchor, isRangeReturn } = require('../../src/electron/macosRange');

const {
  createMacosGlassApi,
  validateToolbarSlot,
  applyMacosGlass,
  hideMacosSplitSidebar,
  refreshMacosGlass,
  macosGlassBackdropMode,
  syncMacosToolbar,
  clearMacosGlass,
  syncMacosMinimizeBacking,
  restoreMacosMinimizeBacking,
  clearMacosMinimizeBacking
} = require('../../src/electron/macosGlassNative');

const SIDEBAR = { x: 8, y: 10, width: 224, height: 352, radius: 20 };

function createMockObjcHarness(options = {}) {
  const NATIVE_VIEW = 0x1001n;
  const NATIVE_WINDOW = 0x2001n;
  const CONTENT_VIEW = 0x3001n;
  const CONTENT_LAYER = 0x3002n;
  const GLASS_CLASS = 0x4001n;
  const NSCOLOR_CLASS = 0x5001n;
  const CLEAR_COLOR = 0x5002n;
  const CLEAR_CG_COLOR = 0x5003n;
  const GLASS_ALLOC = 0x6001n;
  const GLASS_VIEW = 0x6002n;
  const NSVIEW_CLASS = 0x7001n;
  const BACKING_ALLOC = 0x7002n;
  const BACKING_VIEW = 0x7003n;
  const BACKING_LAYER = 0x7004n;
  const VEV_CLASS = 0x8001n;
  const VIBRANT_VIEW = 0x8002n;
  const NSSTRING_CLASS = 0x9001n;
  const NSOBJECT_CLASS = 0x9002n;
  const CENTER_CLASS = 0x9003n;
  const DEFAULT_CENTER = 0x9004n;
  const CATRANSACTION_CLASS = 0x9005n;
  const OBSERVER_CLASS = 0x9006n;
  const OBSERVER_ALLOC = 0x9007n;
  const OBSERVER_INSTANCE = 0x9008n;

  const REFRESH_BUTTON = 0x9101n;
  const POPUP_CLASS = 0x9150n;
  const POPUP_BUTTON = 0x9151n;
  const MENU_CLASS = 0x9152n;
  const MENU_INSTANCE = 0x9153n;
  const SWITCH_CLASS = 0x9301n;
  const SWITCH = 0x9302n;
  const SEGMENTS_CLASS = 0x9201n;
  const SEGMENTS = 0x9202n;
  const BAR_CLASS = 0x9231n;
  const BAR = 0x9232n;
  const PERIOD_GLASS = 0x9203n;
  const BACKDROP_CLASS = 0x9220n;
  const BACKDROP_ALLOC = 0x9221n;
  const BACKDROP_VIEW = 0x9222n;
  let switchState = 0;
  let selectedSegment = -1;
  const backdropPayloads = [];
  const ACCESSORY = 0x9102n;
  const ACCESSORY_CLASS = 0x9103n;
  const refreshBounds = { origin: { x: 0, y: 0 }, size: { width: 80, height: 30 } };
  const selectorsByName = new Map();
  const namesBySelector = new Map();
  let nextSelector = 100n;

  function registerSelector(name) {
    if (!selectorsByName.has(name)) {
      const id = nextSelector;
      nextSelector += 1n;
      selectorsByName.set(name, id);
      namesBySelector.set(id, name);
    }
    return selectorsByName.get(name);
  }

  let destroyed = false;
  let glassSuperview = 0n;
  let backdropSuperview = 0n;
  let backingSuperview = 0n;
  let released = 0;
  let backdropReleased = 0;
  let backingAllocCount = 0;
  let backingReleased = 0;
  let glassHidden = false;
  let backdropHidden = false;
  let vibrantHidden = false;
  let backingHidden = false;
  let nextCbId = 0xA000n;
  let nextColorId = 0xB000n;
  const calls = [];
  const registeredCallbacks = new Map();
  const methodImps = new Map();
  const observers = [];
  const createdStrings = new Map();
  const srgbColors = new Map();
  const cgColors = new Map();
  const supportsClearColor = options.supportsClearColor !== false;
  const enableMinimizeBridge = options.enableMinimizeBridge === true;
  const nativeTabRole = options.nativeTabRole !== false;
  const sidebarBackdrop = options.sidebarBackdrop === true;
  let backdropModeCode = options.backdropModeCode ?? 1;
  const syncBackdropFails = options.syncBackdropFails === true;
  let hasVibrantView = options.hasVibrantView === true;

  const koffi = {
    struct: (name, fields) => ({ kind: 'struct', name, fields }),
    pointer: (type) => ({ kind: 'pointer', type }),
    out: (type) => ({ kind: 'out', type }),
    ...(enableMinimizeBridge ? {
      proto: (sig) => ({ kind: 'proto', sig }),
      register: (fn) => {
        const ptr = nextCbId;
        nextCbId += 1n;
        registeredCallbacks.set(ptr, fn);
        return ptr;
      },
      address: (ptr) => ptr
    } : {}),
    load: () => ({
      func(fnName, retType, _argTypes) {
        if (fnName === 'objc_getClass') {
          return (name) => {
            if (name === 'NSGlassEffectView') return GLASS_CLASS;
            if (name === 'JiranSidebarBackdrop') return sidebarBackdrop ? BACKDROP_CLASS : 0n;
            if (name === 'NSColor') return supportsClearColor ? NSCOLOR_CLASS : 0n;
            if (name === 'NSString' && (enableMinimizeBridge || sidebarBackdrop)) return NSSTRING_CLASS;
            if (!enableMinimizeBridge) return 0n;
            if (name === 'NSView') return NSVIEW_CLASS;
            if (name === 'NSVisualEffectView') return VEV_CLASS;
            if (name === 'NSImage' || name === 'NSButton') return 0x9110n;
            if (name === 'NSPopUpButton') return POPUP_CLASS;
            if (name === 'NSMenu') return MENU_CLASS;
            if (name === 'NSSwitch') return SWITCH_CLASS;
            if (name === 'JiranCompareBar') return BAR_CLASS;
            if (name === 'NSSegmentedControl') return SEGMENTS_CLASS;
            if (name === 'NSTitlebarAccessoryViewController') return ACCESSORY_CLASS;
            if (name === 'NSString') return NSSTRING_CLASS;
            if (name === 'NSObject') return NSOBJECT_CLASS;
            if (name === 'NSNotificationCenter') return CENTER_CLASS;
            if (name === 'CATransaction') return CATRANSACTION_CLASS;
            return 0n;
          };
        }
        if (enableMinimizeBridge && fnName === 'objc_lookUpClass') {
          return () => 0n;
        }
        if (enableMinimizeBridge && fnName === 'objc_allocateClassPair') {
          return () => OBSERVER_CLASS;
        }
        if (enableMinimizeBridge && fnName === 'objc_registerClassPair') {
          return () => {};
        }
        if (enableMinimizeBridge && fnName === 'class_addMethod') {
          return (_cls, selPtr, imp) => {
            methodImps.set(namesBySelector.get(selPtr), registeredCallbacks.get(imp));
            return true;
          };
        }
        if (fnName === 'sel_registerName') {
          return (name) => registerSelector(name);
        }
        if (fnName === 'objc_msgSend_stret') {
          return (outRect, recv, sel) => {
            const name = namesBySelector.get(sel);
            calls.push([name, recv]);
            if (name === 'bounds' && recv === SEGMENTS) Object.assign(outRect, { size: { height: options.segmentHeight } });
            if (name === 'bounds' && recv === REFRESH_BUTTON) Object.assign(outRect, refreshBounds);
            if (name === 'bounds' && recv === CONTENT_VIEW) {
              outRect.origin = { x: 0, y: 0 };
              outRect.size = { width: 1120, height: 740 };
            }
          };
        }
        if (fnName === 'objc_msgSend') {
          const isStructReturn = typeof retType === 'object' && retType?.kind === 'struct';
          return (recv, sel, ...args) => {
            const name = namesBySelector.get(sel);
            const allowDestroyed = new Set([GLASS_VIEW, BACKDROP_VIEW, PERIOD_GLASS, BACKING_VIEW, DEFAULT_CENTER]);
            assert.ok(!destroyed || allowDestroyed.has(recv), `destroyed window/view dereferenced via ${name}`);
            calls.push([name, recv, ...args]);

            if (isStructReturn && name === 'bounds' && recv === SEGMENTS) return { size: { height: options.segmentHeight } };
            if (isStructReturn && name === 'bounds' && recv === REFRESH_BUTTON) return refreshBounds;
            if (name === 'imageWithSystemSymbolName:accessibilityDescription:') return 0x9120n;
            if (name === 'buttonWithImage:target:action:') return REFRESH_BUTTON;
            if (name === 'alloc' && recv === MENU_CLASS) return MENU_INSTANCE;
            if (name === 'init' && recv === MENU_INSTANCE) return MENU_INSTANCE;
            if (name === 'popUpButtonWithMenu:target:action:') return POPUP_BUTTON;
            if (name === 'cell' && recv === POPUP_BUTTON) return 0x9154n;
            if (name === 'indexOfSelectedItem' && recv === POPUP_BUTTON) return 0;
            if (name === 'alloc' && recv === SWITCH_CLASS) return SWITCH;
            if (name === 'initWithFrame:' && recv === SWITCH) return SWITCH;
            if (name === 'alloc' && recv === SEGMENTS_CLASS) return SEGMENTS;
            if (name === 'init' && recv === SEGMENTS) return SEGMENTS;
            if (name === 'alloc' && recv === BAR_CLASS) return BAR;
            if (name === 'initWithFrame:' && recv === BAR) return BAR;
            if (name === 'configure:' && recv === BAR) return true;
            if (name === 'actionIndex' && recv === BAR) return 2;
            if (name === 'jiranFitSlot:' || name === 'jiranFitGlassSlot:') return options.fit !== false;
            if (name === 'setState:' && recv === SWITCH) switchState = args[0];
            if (name === 'state' && recv === SWITCH) return switchState;
            if (name === 'setSelectedSegment:' && recv === SEGMENTS) selectedSegment = args[0];
            if (name === 'selectedSegment' && recv === SEGMENTS) return selectedSegment;
            if (name === 'alloc' && recv === ACCESSORY_CLASS) return ACCESSORY;
            if (name === 'init' && recv === ACCESSORY) return ACCESSORY;
            if (isStructReturn && name === 'bounds' && recv === CONTENT_VIEW) {
              return { origin: { x: 0, y: 0 }, size: { width: 1120, height: 740 } };
            }
            if (name === 'window' && recv === NATIVE_VIEW) return NATIVE_WINDOW;
            if (name === 'contentView' && recv === NATIVE_WINDOW) return CONTENT_VIEW;
            if (name === 'backingScaleFactor') return options.scale || 1;
            if (name === 'isFlipped' && recv === CONTENT_VIEW) return options.flipped === true;
            if (name === 'vibrantView' && recv === NATIVE_WINDOW) return hasVibrantView ? VIBRANT_VIEW : 0n;
            if (name === 'subviews' && recv === CONTENT_VIEW) return 0x3100n;
            if (name === 'count' && recv === 0x3100n) return 0n;
            if (name === 'alloc' && recv === GLASS_CLASS) return GLASS_ALLOC;
            if (name === 'initWithFrame:' && recv === GLASS_ALLOC) return glassSuperview ? PERIOD_GLASS : GLASS_VIEW;
            if (name === 'alloc' && recv === BACKDROP_CLASS) return BACKDROP_ALLOC;
            if (name === 'initWithFrame:' && recv === BACKDROP_ALLOC) return BACKDROP_VIEW;
            if (name === 'jiranSyncSidebar:' && recv === BACKDROP_VIEW) {
              const raw = createdStrings.get(args[0]);
              backdropPayloads.push(JSON.parse(raw));
              return !syncBackdropFails;
            }
            if (name === 'jiranBackdropMode' && recv === BACKDROP_VIEW) return backdropModeCode;
            if (name === 'alloc' && recv === NSVIEW_CLASS) { backingAllocCount += 1; return BACKING_ALLOC; }
            if (name === 'initWithFrame:' && recv === BACKING_ALLOC) return BACKING_VIEW;
            if (name === 'alloc' && recv === OBSERVER_CLASS) return OBSERVER_ALLOC;
            if (name === 'init' && recv === OBSERVER_ALLOC) return OBSERVER_INSTANCE;
            if (name === 'defaultCenter' && recv === CENTER_CLASS) return DEFAULT_CENTER;
            if (name === 'stringWithUTF8String:' && recv === NSSTRING_CLASS) {
              const ptr = nextColorId;
              nextColorId += 1n;
              createdStrings.set(ptr, args[0]);
              return ptr;
            }
            if (name === 'clearColor' && recv === NSCOLOR_CLASS) return CLEAR_COLOR;
            if (name === 'colorWithSRGBRed:green:blue:alpha:' && recv === NSCOLOR_CLASS) {
              const nsColor = nextColorId;
              const cgColor = nextColorId + 1n;
              nextColorId += 2n;
              srgbColors.set(nsColor, args);
              cgColors.set(cgColor, args);
              return nsColor;
            }
            if (name === 'CGColor' && recv === CLEAR_COLOR) return CLEAR_CG_COLOR;
            if (name === 'CGColor' && srgbColors.has(recv)) return recv + 1n;
            if (name === 'layer' && recv === CONTENT_VIEW) return CONTENT_LAYER;
            if (name === 'layer' && recv === BACKING_VIEW) return BACKING_LAYER;
            if (name === 'superview' && recv === GLASS_VIEW) return glassSuperview;
            if (name === 'superview' && recv === BACKDROP_VIEW) return backdropSuperview;
            if (name === 'superview' && recv === BACKING_VIEW) return backingSuperview;
            if (name === 'addSubview:positioned:relativeTo:' && recv === CONTENT_VIEW) {
              if (args[0] === GLASS_VIEW) glassSuperview = CONTENT_VIEW;
              if (args[0] === BACKDROP_VIEW) backdropSuperview = CONTENT_VIEW;
              if (args[0] === BACKING_VIEW) backingSuperview = CONTENT_VIEW;
            }
            if (name === 'removeFromSuperview' && recv === GLASS_VIEW) glassSuperview = 0n;
            if (name === 'removeFromSuperview' && recv === BACKDROP_VIEW) backdropSuperview = 0n;
            if (name === 'removeFromSuperview' && recv === BACKING_VIEW) backingSuperview = 0n;
            if (name === 'release' && recv === GLASS_VIEW) released += 1;
            if (name === 'release' && recv === BACKDROP_VIEW) backdropReleased += 1;
            if (name === 'release' && recv === BACKING_VIEW) backingReleased += 1;
            if (name === 'isHidden') {
              if (recv === GLASS_VIEW) return glassHidden;
              if (recv === BACKDROP_VIEW) return backdropHidden;
              if (recv === VIBRANT_VIEW) return vibrantHidden;
              if (recv === BACKING_VIEW) return backingHidden;
            }
            if (name === 'setHidden:') {
              if (recv === GLASS_VIEW) glassHidden = Boolean(args[0]);
              if (recv === BACKDROP_VIEW) backdropHidden = Boolean(args[0]);
              if (recv === VIBRANT_VIEW) vibrantHidden = Boolean(args[0]);
              if (recv === BACKING_VIEW) backingHidden = Boolean(args[0]);
            }
            if (name === 'addObserver:selector:name:object:' && recv === DEFAULT_CENTER) {
              observers.push({
                observer: args[0],
                selName: namesBySelector.get(args[1]),
                notifName: createdStrings.get(args[2]),
                object: args[3]
              });
            }
            if (name === 'removeObserver:' && recv === DEFAULT_CENTER) {
              observers.length = 0;
            }
            if (name === 'object' && recv === 0xD001n) return NATIVE_WINDOW;
            if (name === 'instancesRespondToSelector:') {
              const targetSel = namesBySelector.get(args[0]);
              if (recv === SEGMENTS_CLASS && targetSel === 'setRole:') return nativeTabRole;
              return false;
            }
            if (name === 'respondsToSelector:') {
              const targetSel = namesBySelector.get(args[0]);
              if (targetSel === 'setRole:') return nativeTabRole;
              if (targetSel === 'jiranRefreshBackdrop' && recv === BACKDROP_VIEW) return true;
              return [
                'instancesRespondToSelector:',
                'setStyle:',
                'setBorderShape:',
                'jiranFitSlot:', 'jiranFitGlassSlot:',
                'setEffectIsInteractive:',
                'jiranApplyContinuousCorners',
                'jiranSetAlignmentFrame:',
                'jiranFadeIn:',
                'setCornerRadius:',
                'setMasksToBounds:',
                'setOpaque:',
                'setBackgroundColor:',
                'superview',
                'vibrantView',
                'subviews',
                'isHidden',
                'setHidden:',
                'setNeedsDisplay:',
                'setNeedsLayout:',
                'layoutSubtreeIfNeeded',
                'invalidateShadow',
                'setAppearance:',
                'setWantsLayer:',
                'layer',
                'CGColor'
              ].includes(targetSel);
            }
            return 0n;
          };
        }
        throw new Error(`unexpected objc fn: ${fnName}`);
      }
    })
  };

  function postWindowNotification(notifName) {
    for (const entry of [...observers]) {
      if (entry.notifName !== notifName) continue;
      const fn = methodImps.get(entry.selName);
      if (fn) fn(entry.observer, 0n, 0xD001n);
    }
  }

  function makeWindow({ fullScreen = false } = {}) {
    const handle = Buffer.alloc(8);
    handle.writeBigUInt64LE(NATIVE_VIEW);
    const closedListeners = [];
    return {
      isDestroyed: () => destroyed,
      isFullScreen: () => fullScreen,
      getNativeWindowHandle: () => {
        if (destroyed) throw new Error('window is destroyed');
        return handle;
      },
      once: (event, cb) => {
        if (event === 'closed') closedListeners.push(cb);
      },
      emitClosed: () => {
        destroyed = true;
        for (const cb of closedListeners.splice(0)) cb();
      },
      closedListenerCount: () => closedListeners.length
    };
  }

  return {
    koffi,
    calls,
    constants: {
      NATIVE_VIEW,
      NATIVE_WINDOW,
      CONTENT_VIEW,
      CONTENT_LAYER,
      GLASS_VIEW,
      BACKDROP_VIEW,
      PERIOD_GLASS,
      REFRESH_BUTTON,
      POPUP_BUTTON,
      SWITCH, SEGMENTS,
      BACKING_VIEW,
      BACKING_LAYER,
      VIBRANT_VIEW,
      CLEAR_COLOR,
      CLEAR_CG_COLOR
    },
    getReleased: () => released,
    getBackdropReleased: () => backdropReleased,
    setBackdropModeCode: (code) => { backdropModeCode = code; },
    backdropPayloads,
    getBackdropSuperview: () => backdropSuperview,
    getBackingStats: () => ({
      allocCount: backingAllocCount,
      released: backingReleased,
      superview: backingSuperview,
      backingHidden,
      glassHidden,
      backdropHidden,
      vibrantHidden,
      observerCount: observers.length,
      cgColors
    }),
    setVibrantView: (active) => { hasVibrantView = Boolean(active); },
    pressRefresh: () => methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, REFRESH_BUTTON),
    pressSwitch: () => methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, SWITCH),
    removeFirstModel: () => methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, BAR),
    selectSegment(index) {
      selectedSegment = index;
      methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, SEGMENTS);
    },
    postWindowNotification,
    getGlassSuperview: () => glassSuperview,
    makeWindow
  };
}

test('only unmodified Return and keypad Enter submit the native range editor', () => {
  assert.equal(isRangeReturn(36, 0), true);
  assert.equal(isRangeReturn(76, 1 << 21), true);
  for (const key of [48, 53, 123, 124, 125, 126]) assert.equal(isRangeReturn(key, 0), false);
  for (const bit of [17, 18, 19, 20]) assert.equal(isRangeReturn(36, 1 << bit), false);
});

test('native segment groups keep their roles and acquire one glass host on both generations', () => {
  const groups = {
    periods: ['today', 'month'], activity: ['all', 'year'], heatmap: ['tokens', 'cost'],
    sync: ['local', 'client'], usage: ['tools', 'models', 'projects', 'sessions', 'fingerprints'], columns: ['compact', 'full'],
    fingerprints: ['profiles', 'insights', 'history', 'alerts'], fpalerts: ['open', 'acknowledged', 'resolved']
  };
  for (const nativeTabRole of [false, true]) {
    for (const [slot, values] of Object.entries(groups)) {
      const harness = createMockObjcHarness({ enableMinimizeBridge: true, nativeTabRole });
      const api = createMacosGlassApi(harness.koffi);
      const { NATIVE_VIEW, SEGMENTS } = harness.constants;
      api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
      const layout = { x: 330, y: 212, width: 155, height: 38, label: slot, selected: values[0],
        interactive: true, items: values.map(value => ({ value, title: value })) };
      const selected = [];
      assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, layout, 1, value => selected.push(value)));
      const last = name => harness.calls.filter(([method]) => method === name).at(-1);
      assert.deepEqual(last('setControlSize:'), ['setControlSize:', SEGMENTS, 4]);
      assert.ok(last('jiranFitGlassSlot:'));
      if (nativeTabRole) assert.deepEqual(last('setRole:'), ['setRole:', SEGMENTS, 1]);
      else assert.equal(last('setRole:'), undefined);
      assert.ok(last('setContentView:'));
      harness.selectSegment(1);
      assert.deepEqual(selected, [values[1]]);
      assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, { ...layout, selected: values[1] }, 1, () => {}));
      assert.equal(harness.calls.filter(([method, recv]) => method === 'init' && recv === SEGMENTS).length, 1);
      assert.equal(harness.calls.filter(([method]) => method === 'setContentView:').length, 1);
      api.syncToolbarControl(NATIVE_VIEW, slot, null, 1, () => {});
      assert.deepEqual(last('release'), ['release', harness.constants.PERIOD_GLASS]);
    }
  }
});

test('date anchors account for zoom and content coordinates and reject malformed requests', () => {
  const bounds = { origin: { x: 3, y: 2 }, size: { width: 720, height: 500 } };
  const request = { from: 0, to: 60000, locale: 'zh-CN', x: 420, y: 20, width: 36, height: 36 };
  assert.deepEqual(rangeAnchor(request, bounds, 1.5, false),
    { origin: { x: 633, y: 418 }, size: { width: 54, height: 54 } });
  assert.equal(rangeAnchor(request, bounds, 1.5, true).origin.y, 32);
  for (const patch of [{ x: 500 }, { y: -1 }, { locale: 'unknown' }, { width: 0 }, { to: NaN }, { from: 1e18 }]) {
    assert.equal(rangeAnchor({ ...request, ...patch }, bounds, 1.5, false), null);
  }
});

test('split toolbar drops departing controls and their actions before mounting the next page', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { GLASS_VIEW, SWITCH } = harness.constants;
  const win = harness.makeWindow();
  const actions = [];
  const sync = layouts => syncMacosToolbar(win, layouts, slot => actions.push(slot), null, { api, nativeZoom: 1 });
  const columns = { x: 320, y: 120, width: 150, height: 38, label: 'Columns', selected: 'compact',
    items: ['compact', 'full'].map(value => ({ value, title: value })) };
  const toggle = { x: 250, y: 124, width: 54, height: 24, label: 'Compare', checked: true };
  assert.deepEqual(sync({ columns, compare: toggle }), ['columns', 'compare']);
  harness.selectSegment(1);
  const before = harness.calls.length;
  assert.deepEqual(sync({ login: toggle, columns: { ...columns, width: 0 } }), ['login']);
  const calls = harness.calls.slice(before);
  const mount = calls.findIndex(([name]) => name === 'addSubview:positioned:relativeTo:');
  for (const view of [GLASS_VIEW, SWITCH]) {
    const detach = calls.findIndex(([name, target, hidden]) => target === view
      && (view === GLASS_VIEW ? name === 'removeFromSuperview' : name === 'setHidden:' && hidden));
    assert.ok(detach >= 0 && detach < mount);
  }
  harness.selectSegment(0);
  assert.deepEqual(actions, ['columns']);
});

test('Compare Models uses one regular native switch without a second glass track', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, CONTENT_VIEW, SWITCH } = harness.constants;
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  const layout = { x: 640, y: 110, width: 54, height: 24, label: 'Compare Models', checked: true };
  const sync = (changes, zoom = 1) => api.syncToolbarControl(NATIVE_VIEW, 'compare', { ...layout, ...changes }, zoom, () => {});
  const calls = method => harness.calls.filter(([name]) => name === method);
  assert.ok(sync({}));
  const attach = calls('addSubview:positioned:relativeTo:').at(-1);
  assert.deepEqual(attach.slice(1, 3), [CONTENT_VIEW, SWITCH]);
  const size = calls('setControlSize:').at(-1);
  assert.deepEqual(size, ['setControlSize:', SWITCH, 0]);
  assert.ok(harness.calls.indexOf(size) < harness.calls.indexOf(attach));
  assert.deepEqual(calls('setState:').at(-1), ['setState:', SWITCH, 1]);
  assert.ok(sync({ checked: false, disabled: true }));
  assert.deepEqual(calls('setEnabled:').at(-1), ['setEnabled:', SWITCH, false]);
  assert.equal(calls('setContentView:').length, 0);
  assert.equal(calls('addSubview:positioned:relativeTo:').filter(call => call[2] === SWITCH).length, 1);
  assert.ok(sync({}, 0.85));
  assert.deepEqual(calls('setControlSize:').at(-1), ['setControlSize:', SWITCH, 1]);
  assert.ok(sync({}, 0.7));
  assert.deepEqual(calls('setControlSize:').at(-1), ['setControlSize:', SWITCH, 2]);
  assert.equal(sync({}, 0.6), false);
  assert.deepEqual(calls('release').at(-1), ['release', SWITCH]);
});

test('the glass comparison bar accepts only a bounded selection and localized actions', () => {
  const bar = {
    x: 300, y: 600, width: 640, height: 56, label: '2 / 4 models', start: 'Compare',
    models: ['one', 'two'], remove: 'Remove', clear: 'Clear'
  };
  const valid = patch => Boolean(validateToolbarSlot('comparebar', { ...bar, ...patch }));
  assert.ok(valid({}));
  assert.ok(valid({ models: [], clear: '', remove: '' }));
  assert.ok(valid({ models: ['one', 'two', 'three', 'four'] }));
  for (const patch of [
    { models: ['one', 'one'] }, { models: ['one', 'two', 'three', 'four', 'five'] },
    { models: [null] }, { models: Array(1) }, { models: [''] }, { models: ['x'.repeat(513)] },
    { items: [] }, { start: '' }, { clear: false }, { remove: '' }, { height: 65 }
  ]) assert.equal(valid(patch), false);
  assert.equal(validateToolbarSlot('compare', bar), null);
});

test('split comparison updates one glass view and dispatches the current model snapshot', t => {
  // Node's electron package normally exports a binary path instead of app.
  const electron = require.resolve('electron');
  const original = require.cache[electron];
  require.cache[electron] = { loaded: true, exports: { app: { isPackaged: false } } };
  t.after(() => {
    if (original) require.cache[electron] = original;
    else delete require.cache[electron];
  });
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW } = harness.constants;
  const actions = [];
  const sync = models => api.syncToolbarControl(NATIVE_VIEW, 'comparebar', {
    x: 100, y: 600, width: 640, height: 50, label: models.length + ' / 4', models,
    start: 'Compare', clear: models.length ? 'Clear' : '', remove: models.length ? 'Remove' : '', interactive: true
  }, 1, action => actions.push(action));
  const count = method => harness.calls.filter(([name]) => name === method).length;
  assert.ok(sync([]));
  assert.ok(sync(['one', 'two']));
  harness.removeFirstModel();
  assert.ok(sync(['two', 'three']));
  harness.removeFirstModel();
  assert.ok(sync(['two', 'three']));
  assert.ok(sync([]));
  assert.equal(count('configure:'), 4);
  assert.equal(count('setContentView:'), 1);
  assert.equal(count('removeFromSuperview'), 0);
  assert.deepEqual(actions, [{ index: 2, models: ['one', 'two'] }, { index: 2, models: ['two', 'three'] }]);

});

test('settings use one system switch with no glass wrapper or overlay', () => {
  for (const slot of ['login', 'hidden', 'tray', 'insecure', 'monitor']) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true });
    const api = createMacosGlassApi(harness.koffi);
    const { NATIVE_VIEW, CONTENT_VIEW, SWITCH } = harness.constants;
    api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
    const layout = { x: 640, y: 110, width: 40, height: 22, label: slot, checked: true, interactive: true };
    const calls = method => harness.calls.filter(([name]) => name === method);
    assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, layout, 1, () => {}));
    assert.deepEqual(calls('addSubview:positioned:relativeTo:').at(-1).slice(1, 3), [CONTENT_VIEW, SWITCH]);
    assert.deepEqual(calls('setState:').at(-1), ['setState:', SWITCH, 1]);
    const actions = [];
    for (const disabled of [true, false]) {
      const next = { ...layout, checked: false, interactive: false, disabled };
      assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, next, 1, value => actions.push(value)));
      assert.deepEqual(calls('setEnabled:').at(-1), ['setEnabled:', SWITCH, !disabled]);
      harness.pressSwitch();
      assert.deepEqual(actions, disabled ? [] : [false]);
    }
    assert.equal(calls('setContentView:').length, 0);
    assert.deepEqual(calls('setState:').at(-1), ['setState:', SWITCH, 0]);
    assert.equal(calls('addSubview:positioned:relativeTo:').filter(([, , view]) => view === SWITCH).length, 1);
    api.syncToolbarControl(NATIVE_VIEW, slot, null, 1, () => {});
  }
});

test('switch state and segmented choices are restricted to their own settings', () => {
  const slot = { x: 16, y: 32, width: 40, height: 22, label: 'Setting', checked: false };
  for (const name of ['tray', 'login', 'hidden', 'insecure', 'monitor', 'compare']) {
    assert.equal(validateToolbarSlot(name, slot), slot);
    assert.ok(validateToolbarSlot(name, { ...slot, disabled: true }));
    assert.equal(validateToolbarSlot(name, { ...slot, disabled: 'false' }), null);
    assert.equal(validateToolbarSlot(name, { ...slot, checked: 'true' }), null);
    assert.equal(validateToolbarSlot(name, { ...slot, items: [] }), null);
  }
  for (const [name, selected] of [['activity', 'year'], ['heatmap', 'cost'], ['sync', 'client'], ['columns', 'full']]) {
    const layout = { ...slot, width: 180, selected, items: [{ value: selected, title: 'Selected' }] };
    assert.equal(validateToolbarSlot(name, layout), layout);
    assert.equal(validateToolbarSlot('usage', layout), null);
  }
});

test('toolbar layout distinguishes Usage tabs from periods and permits duplicate device names', () => {
  const layout = {
    x: 12, y: 72, width: 260, height: 38, label: 'Usage', selected: 'models',
    items: [{ value: 'tools', title: 'Tools' }, { value: 'models', title: 'Models' }]
  };
  assert.equal(validateToolbarSlot('usage', layout), layout);
  assert.equal(validateToolbarSlot('tools', { ...layout, items: undefined, radius: 16 }), null);
  assert.equal(validateToolbarSlot('periods', layout), null);
  assert.equal(validateToolbarSlot('filter', layout), null);
  const devices = { ...layout, selected: 'dev-b', items: [
    { value: 'dev-a', title: 'Mac' }, { value: 'dev-b', title: 'Mac' }
  ] };
  for (const slot of ['device', 'provider', 'quotasource', 'usagesort', 'modelsort', 'trenddevice', 'trendrange', 'trendmetric', 'trendstack',
    'language', 'theme', 'currency', 'surface', 'motion', 'channel']) {
    assert.equal(validateToolbarSlot(slot, devices), devices);
    assert.equal(validateToolbarSlot(slot, { ...devices, items: [] }), null);
    assert.equal(validateToolbarSlot(slot, { ...devices, items: Array(513).fill(devices.items[1]) }), null);
  }
  assert.equal(validateToolbarSlot('device', { ...devices, selected: 'removed' }), null);
  assert.equal(validateToolbarSlot('usage', { ...layout, height: 80 }), null);
});

test('the glass period control tracks the scrolled slot and dispatches the visible period keys', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, SEGMENTS } = harness.constants;
  const choices = [];
  const select = value => choices.push(value);
  const layout = {
    label: 'Reporting period', selected: 'month', interactive: true,
    x: 240, y: 100, width: 320, height: 40,
    items: [{ value: 'today', title: 'Day' }, { value: 'month', title: 'Month' }]
  };
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'periods', layout, 1.25, select), true);
  const calls = name => harness.calls.filter(([method]) => method === name);
  assert.deepEqual(calls('setRole:'), [['setRole:', SEGMENTS, 1]]);
  assert.deepEqual(calls('setSelectedSegment:').at(-1), ['setSelectedSegment:', SEGMENTS, 1]);
  assert.deepEqual(calls('setTrackingMode:').at(-1), ['setTrackingMode:', SEGMENTS, 0]);
  assert.deepEqual(calls('setContinuous:').at(-1), ['setContinuous:', SEGMENTS, false]);
  assert.equal(calls('jiranFitGlassSlot:').length, 1);
  harness.selectSegment(0);
  const scrolled = { ...layout, y: 44, selected: 'today', interactive: false };
  api.syncToolbarControl(NATIVE_VIEW, 'periods', scrolled, 1.25, select);
  assert.equal(calls('setContentView:').length, 1);
  assert.deepEqual(calls('jiranFitGlassSlot:').at(-1), ['jiranFitGlassSlot:', SEGMENTS, {
    origin: { x: 0, y: 0 }, size: { width: 400, height: 50 }
  }]);
  assert.equal(calls('setEffectIsInteractive:').length, 2);
  assert.equal(calls('setSelectedSegment:').length, 1, 'renderer acknowledgement never replays the release');
  harness.selectSegment(1);
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'periods', null, 1, select), false);
  harness.selectSegment(0);
  assert.deepEqual(choices, ['today', 'month']);
  assert.deepEqual(calls('release').at(-1), ['release', harness.constants.PERIOD_GLASS]);
});

test('zoom fits the split period control before mounting a single Regular glass host', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, SEGMENTS } = harness.constants;
  const layout = {
    x: 100, y: 100, width: 260, height: 38, label: 'Period', selected: 'today', interactive: true,
    items: [{ value: 'today', title: 'Day' }, { value: 'month', title: 'Month' }]
  };
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  assert.ok(api.syncToolbarControl(NATIVE_VIEW, 'periods', layout, 1.35, () => {}));
  const last = method => harness.calls.filter(([name]) => name === method).at(-1);
  assert.deepEqual(last('jiranFitGlassSlot:'), ['jiranFitGlassSlot:', SEGMENTS, {
    origin: { x: 0, y: 0 }, size: { width: 351, height: 51 }
  }]);
  assert.deepEqual(last('setContentView:'), ['setContentView:', harness.constants.PERIOD_GLASS, SEGMENTS]);
  assert.deepEqual(last('setCornerRadius:'), ['setCornerRadius:', harness.constants.PERIOD_GLASS, 25.5]);
});

test('the sidebar glass follows the zoomed sidebar beneath the renderer', () => {
  const harness = createMockObjcHarness();
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();

  assert.equal(api.supported, true);
  assert.equal(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR, zoomFactor: 1.5 }), true);

  const call = (name) => harness.calls.find(([entry]) => entry === name);
  const { CONTENT_VIEW, CONTENT_LAYER, GLASS_VIEW, NATIVE_WINDOW, CLEAR_COLOR, CLEAR_CG_COLOR } = harness.constants;

  assert.deepEqual(call('setOpaque:'), ['setOpaque:', NATIVE_WINDOW, false]);
  assert.deepEqual(call('setBackgroundColor:'), ['setBackgroundColor:', NATIVE_WINDOW, CLEAR_COLOR]);
  assert.ok(harness.calls.some(([name, recv, val]) => name === 'setBackgroundColor:' && recv === CONTENT_LAYER && val === CLEAR_CG_COLOR));
  assert.deepEqual(call('addSubview:positioned:relativeTo:'), [
    'addSubview:positioned:relativeTo:',
    CONTENT_VIEW,
    GLASS_VIEW,
    -1,
    0
  ]);
  assert.deepEqual(call('setStyle:'), ['setStyle:', GLASS_VIEW, 0]);
  assert.deepEqual(call('setFrame:'), ['setFrame:', GLASS_VIEW, {
    origin: { x: 12, y: 197 }, size: { width: 336, height: 528 }
  }]);
  assert.deepEqual(call('setCornerRadius:'), ['setCornerRadius:', GLASS_VIEW, 30]);
  assert.deepEqual(call('setAutoresizingMask:'), ['setAutoresizingMask:', GLASS_VIEW, 1n << 4n]);
  const styleIdx = harness.calls.findIndex(([name, recv]) => name === 'setStyle:' && recv === GLASS_VIEW);
  const addIdx = harness.calls.findIndex(([name, recv, view]) => name === 'addSubview:positioned:relativeTo:' && recv === CONTENT_VIEW && view === GLASS_VIEW);
  assert.ok(styleIdx >= 0 && styleIdx < addIdx, 'glass style should be configured before attaching to contentView');
  assert.ok(harness.calls.some(([name, recv, val]) => name === 'setAppearance:' && recv === GLASS_VIEW && val === 0));
  assert.ok(harness.calls.some(([name, recv, val]) => name === 'setNeedsLayout:' && recv === GLASS_VIEW && val === true));
  assert.ok(harness.calls.some(([name, recv]) => name === 'layoutSubtreeIfNeeded' && recv === GLASS_VIEW));
  assert.ok(harness.calls.some(([name, recv]) => name === 'invalidateShadow' && recv === NATIVE_WINDOW));
  assert.equal(harness.calls.some(([name, recv]) => name === 'jiranApplyContinuousCorners' && recv === GLASS_VIEW), false,
    'must not force wantsLayer/layer mutations directly on NSGlassEffectView');
});

test('the sidebar keeps its rounded shape on resize and reuses its native view', () => {
  const harness = createMockObjcHarness({ flipped: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  const options = { platform: 'darwin', api, sidebar: SIDEBAR };
  const { GLASS_VIEW } = harness.constants;

  assert.equal(applyMacosGlass(win, 'liquid-glass', options), true);
  assert.equal(applyMacosGlass(win, 'liquid-glass', { ...options, sidebar: { ...SIDEBAR, height: 580 } }), true);
  assert.deepEqual(harness.calls.filter(([name]) => name === 'setFrame:').at(-1), ['setFrame:', GLASS_VIEW, {
    origin: { x: 8, y: 10 }, size: { width: 224, height: 580 }
  }]);
  assert.deepEqual(harness.calls.filter(([name]) => name === 'setCornerRadius:').at(-1), ['setCornerRadius:', GLASS_VIEW, 20]);
  assert.equal(harness.calls.filter(([name]) => name === 'addSubview:positioned:relativeTo:').length, 1);

  // Toggling vibrancy <-> liquid-glass repeatedly must not stack closed listeners.
  assert.equal(clearMacosGlass(win, { platform: 'darwin', api }), true);
  assert.equal(applyMacosGlass(win, 'liquid-glass', options), true);
  assert.equal(win.closedListenerCount(), 1);
  assert.equal(harness.getReleased(), 1);

  win.emitClosed();
  assert.equal(harness.getReleased(), 2, 'closed window releases retained glassView without touching destroyed window pointers');
  assert.equal(harness.getGlassSuperview(), 0n);

  // Calling clearMacosGlass after closed is a safe no-op.
  assert.equal(clearMacosGlass(win, { platform: 'darwin', api }), false);
});

test('invalid sidebar geometry never installs a native view', () => {
  const harness = createMockObjcHarness();
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();

  for (const sidebar of [null, {}, { ...SIDEBAR, width: -1 }, { ...SIDEBAR, y: 750 }, { ...SIDEBAR, radius: Infinity }]) {
    assert.equal(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar }), false);
  }
  assert.equal(harness.getGlassSuperview(), 0n);
});

test('minimize backing hides NSGlassEffectView and inserts solid backing across Light and Dark themes', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow({ fullScreen: false });
  const { CONTENT_VIEW, BACKING_VIEW, BACKING_LAYER, NATIVE_WINDOW, CLEAR_COLOR } = harness.constants;

  let surfaceHex = '#f5f5f5';
  let restoreCalls = 0;
  assert.equal(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR }), true);
  assert.equal(syncMacosMinimizeBacking(win, {
    platform: 'darwin',
    api,
    getBackgroundHex: () => surfaceHex,
    onRestore: () => { restoreCalls += 1; }
  }), true);
  assert.equal(harness.getBackingStats().observerCount, 2);

  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  let stats = harness.getBackingStats();
  assert.equal(stats.glassHidden, true, 'liquid glass view is hidden while minimized');
  assert.equal(stats.backingHidden, false, 'solid backing view is shown while minimized');
  assert.equal(stats.superview, CONTENT_VIEW);
  assert.equal(stats.allocCount, 1);

  const bgCalls = harness.calls.filter(([name, recv]) => name === 'setBackgroundColor:' && recv === BACKING_LAYER);
  assert.equal(bgCalls.length, 1);
  const lightRgba = stats.cgColors.get(bgCalls[0][2]);
  assert.ok(Math.abs(lightRgba[0] - 0xf5 / 255) < 1e-6 && lightRgba[3] === 1.0);
  assert.ok(harness.calls.some(([name]) => name === 'flush'), 'CATransaction flush runs before minimize capture');
  assert.ok(harness.calls.some(([name, recv, arg]) => name === 'setCornerRadius:' && recv === BACKING_LAYER && arg === 16));
  assert.ok(harness.calls.some(([name, recv, arg]) => name === 'setMasksToBounds:' && recv === BACKING_LAYER && arg === true));

  harness.postWindowNotification('NSWindowDidDeminiaturizeNotification');
  stats = harness.getBackingStats();
  assert.equal(stats.glassHidden, false, 'liquid glass view is unhidden after deminiaturize');
  assert.equal(stats.backingHidden, true);
  assert.equal(stats.superview, 0n, 'backing view is removed from contentView on restore');
  assert.equal(restoreCalls, 1);
  assert.deepEqual(harness.calls.filter(([name, recv]) => name === 'setBackgroundColor:' && recv === NATIVE_WINDOW).at(-1), [
    'setBackgroundColor:',
    NATIVE_WINDOW,
    CLEAR_COLOR
  ]);

  // Second minimize after theme switched to Dark reuses the retained backing view and updates color.
  surfaceHex = '#141414';
  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  stats = harness.getBackingStats();
  assert.equal(stats.allocCount, 1, 'reuses lazily allocated backing view across minimizes');
  const latestDarkCg = harness.calls.filter(([name, recv]) => name === 'setBackgroundColor:' && recv === BACKING_LAYER).at(-1)[2];
  const darkRgba = stats.cgColors.get(latestDarkCg);
  assert.ok(Math.abs(darkRgba[0] - 0x14 / 255) < 1e-6 && darkRgba[3] === 1.0);
  assert.ok(harness.calls.some(([name, recv, arg]) => name === 'addSubview:positioned:relativeTo:' && recv === CONTENT_VIEW && arg === BACKING_VIEW));
});

test('minimize backing supports reveal safeguard and detaches cleanly', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  let restoreCalls = 0;

  assert.equal(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR }), true);
  assert.equal(syncMacosMinimizeBacking(win, {
    platform: 'darwin',
    api,
    getBackgroundHex: () => '#141414',
    onRestore: () => { restoreCalls += 1; }
  }), true);

  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.equal(harness.getBackingStats().glassHidden, true, 'Liquid Glass view is hidden while minimized');
  assert.equal(harness.getBackingStats().backingHidden, false);

  // Reveal safeguard restores hidden glass view if Notification was missed.
  assert.equal(restoreMacosMinimizeBacking(win, { platform: 'darwin', api }), true);
  assert.equal(harness.getBackingStats().glassHidden, false);
  assert.equal(restoreCalls, 1);
  assert.equal(restoreMacosMinimizeBacking(win, { platform: 'darwin', api }), false);

  // Disabling glass releases backing view and removes NSNotificationCenter observer.
  assert.equal(clearMacosMinimizeBacking(win, { platform: 'darwin', api }), true);
  assert.equal(harness.getBackingStats().released, 1);
  assert.equal(harness.getBackingStats().observerCount, 0);
});

test('closing a minimized window releases views and observer without touching destroyed pointers', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true, hasVibrantView: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();

  assert.equal(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR }), true);
  assert.equal(syncMacosMinimizeBacking(win, {
    platform: 'darwin',
    api,
    getBackgroundHex: () => '#f5f5f5'
  }), true);
  assert.equal(win.closedListenerCount(), 1);

  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.equal(harness.getBackingStats().glassHidden, true);

  win.emitClosed();
  assert.equal(harness.getReleased(), 1);
  assert.equal(harness.getBackingStats().released, 1);
  assert.equal(harness.getBackingStats().superview, 0n);
  assert.equal(harness.getBackingStats().observerCount, 0);

  assert.equal(clearMacosGlass(win, { platform: 'darwin', api }), false);
  assert.equal(clearMacosMinimizeBacking(win, { platform: 'darwin', api }), false);
  assert.equal(restoreMacosMinimizeBacking(win, { platform: 'darwin', api }), false);
});

test('restoring a window does not touch a sidebar removed while minimized', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  const options = { platform: 'darwin', api };

  assert.equal(applyMacosGlass(win, 'liquid-glass', { ...options, sidebar: SIDEBAR }), true);
  assert.equal(syncMacosMinimizeBacking(win, options), true);
  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.equal(clearMacosGlass(win, { ...options, keepMinimizeBacking: true }), true);

  const afterRemoval = harness.calls.length;
  harness.postWindowNotification('NSWindowDidDeminiaturizeNotification');
  assert.ok(harness.calls.slice(afterRemoval).every(([, view]) => view !== harness.constants.GLASS_VIEW));
  assert.equal(harness.getReleased(), 1);
  assert.equal(harness.getBackingStats().superview, 0n);
});

test('split detail buttons use native glass and stop dispatching when pooled', () => {
  for (const slot of ['modelback', 'sessionback']) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true });
    const api = createMacosGlassApi(harness.koffi);
    const { NATIVE_VIEW, REFRESH_BUTTON } = harness.constants;
    const layout = { x: 240, y: 112, width: 32, height: 32, label: 'Back' };
    let clicks = 0;
    const sync = frame => api.syncToolbarControl(NATIVE_VIEW, slot, frame, 1, () => { clicks++; }, null, true);
    assert.equal(sync(layout), true);
    const style = method => harness.calls.find(([name, recv]) => name === method && recv === REFRESH_BUTTON)?.[2];
    assert.equal(style('setBorderShape:'), 3);
    assert.equal(style('setBezelStyle:'), 16);
    harness.pressRefresh();
    assert.equal(clicks, 1);
    sync(null);
    harness.pressRefresh();
    assert.equal(clicks, 1);
  }
});

test('split column picker can disable and resume selection without losing its native host', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, SEGMENTS } = harness.constants;
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  const layout = {
    x: 330, y: 212, width: 155, height: 38, label: 'Columns', selected: 'compact',
    items: ['compact', 'full'].map(value => ({ value, title: value }))
  };
  assert.equal(validateToolbarSlot('columns', { ...layout, disabled: 'yes' }), null);
  const choices = [];
  for (const disabled of [true, false]) {
    assert.ok(api.syncToolbarControl(NATIVE_VIEW, 'columns', { ...layout, disabled }, 1, value => choices.push(value), null, true));
    assert.equal(harness.calls.filter(([method, recv]) => method === 'setEnabled:' && recv === SEGMENTS).at(-1)?.[2], !disabled);
    harness.selectSegment(1);
    assert.deepEqual(choices, disabled ? [] : ['full']);
  }
  assert.equal(harness.calls.some(([name, recv]) => name === 'removeFromSuperview' && recv === SEGMENTS), false);
});

test('the sidebar glass button updates its accessible action without losing its native instance', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, REFRESH_BUTTON } = harness.constants;
  const layout = { x: 96, y: 12, width: 32, height: 32, label: 'Menu' };
  let clicks = 0;
  const sync = () => api.syncToolbarControl(NATIVE_VIEW, 'navigation', layout, 1, () => { clicks++; });
  assert.equal(sync(), true);
  assert.ok(harness.calls.some(([name, recv, value]) => name === 'setBorderShape:' && recv === REFRESH_BUTTON && value === 3));
  assert.ok(harness.calls.some(([name, recv, value]) => name === 'setBezelStyle:' && recv === REFRESH_BUTTON && value === 16));
  harness.pressRefresh();
  assert.equal(clicks, 1);
  for (const label of ['Show Sidebar', 'Hide Sidebar', '显示侧边栏']) {
    layout.label = label;
    const start = harness.calls.length;
    assert.equal(sync(), true);
    for (const selector of ['setAccessibilityLabel:', 'setToolTip:']) {
      assert.ok(harness.calls.slice(start).some(([name, recv]) => name === selector && recv === REFRESH_BUTTON));
    }
  }
  assert.equal(harness.calls.filter(([name]) => name === 'buttonWithImage:target:action:').length, 1);
  assert.equal(harness.calls.some(([name, recv]) => name === 'removeFromSuperview' && recv === REFRESH_BUTTON), false);
});

test('the unified glass toolbar refresh and popup controls use aligned frames and capsule/circle bezels', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, REFRESH_BUTTON, POPUP_BUTTON } = harness.constants;
  let clicks = 0;
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });

  const refreshLayout = { x: 1060, y: 10, width: 32, height: 32, label: '刷新', disabled: false, interactive: true };
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'refresh', refreshLayout, 1, () => { clicks += 1; }), true);
  harness.pressRefresh();
  assert.equal(clicks, 1);

  const calls = (selector) => harness.calls.filter(([name]) => name === selector);
  assert.deepEqual(calls('setBezelStyle:').find(([, recv]) => recv === REFRESH_BUTTON), ['setBezelStyle:', REFRESH_BUTTON, 16]);
  assert.deepEqual(calls('setBorderShape:').find(([, recv]) => recv === REFRESH_BUTTON), ['setBorderShape:', REFRESH_BUTTON, 3]);
  assert.deepEqual(calls('setControlSize:').find(([, recv]) => recv === REFRESH_BUTTON), ['setControlSize:', REFRESH_BUTTON, 3]);
  assert.ok(calls('jiranSetAlignmentFrame:').some(([, recv]) => recv === REFRESH_BUTTON));

  // Disabling updates in place without rebuilding the button.
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'refresh', { ...refreshLayout, disabled: true }, 1, () => { clicks += 1; }), true);
  assert.equal(calls('buttonWithImage:target:action:').length, 1);
  assert.deepEqual(calls('setEnabled:').at(-1), ['setEnabled:', REFRESH_BUTTON, false]);

  // Device popup picker adopts Liquid Glass capsule bezel + aligned frame.
  const deviceLayout = {
    x: 620, y: 10, width: 160, height: 32, label: '设备', selected: 'scope:all',
    items: [{ value: 'scope:all', title: '全部设备' }, { value: 'mac-1', title: 'Studio' }]
  };
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'device', deviceLayout, 1, () => {}), true);
  assert.deepEqual(calls('setBezelStyle:').find(([, recv]) => recv === POPUP_BUTTON), ['setBezelStyle:', POPUP_BUTTON, 16]);
  assert.deepEqual(calls('setBorderShape:').find(([, recv]) => recv === POPUP_BUTTON), ['setBorderShape:', POPUP_BUTTON, 1]);
  assert.deepEqual(calls('setControlSize:').find(([, recv]) => recv === POPUP_BUTTON), ['setControlSize:', POPUP_BUTTON, 3]);
  assert.ok(calls('jiranSetAlignmentFrame:').some(([, recv]) => recv === POPUP_BUTTON));

  api.clear(NATIVE_VIEW);
  harness.pressRefresh();
  assert.equal(clicks, 1);
});

test('macOS 26 uses AppKit and reuses the fitted control after scrolling', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true, nativeTabRole: false });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, SEGMENTS } = harness.constants;
  const layout = {
    x: 260, y: 210, width: 180, height: 28, label: 'Activity', selected: 'all', interactive: true,
    items: [{ value: 'all', title: '全部' }, { value: 'year', title: '近一年' }]
  };
  const sync = (data, scrolling) => api.syncToolbarControl(NATIVE_VIEW, 'activity', data, 1, () => {}, null, scrolling);
  assert.equal(sync(layout), true);
  assert.equal(sync(null, true), false);
  assert.equal(sync({ ...layout, y: 140 }), true);
  const calls = name => harness.calls.filter(([m, recv]) => m === name && recv === SEGMENTS);
  assert.equal(calls('init').length, 1);
  assert.equal(calls('setRole:').length, 0);
  assert.equal(calls('release').length, 1, 'the glass body owns the control');
  assert.equal(calls('jiranFitGlassSlot:').length, 1);
  assert.equal(sync(null), false);
  assert.equal(calls('release').length, 1);
});

test('a segment group that cannot fit uses a native menu', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true, fit: false });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, POPUP_BUTTON } = harness.constants;
  const layout = { x: 200, y: 10, width: 130, height: 32, label: 'Usage', selected: 'models',
    items: [{ value: 'tools', title: 'Tools' }, { value: 'models', title: 'Models' }] };
  assert.ok(api.syncToolbarControl(NATIVE_VIEW, 'usage', layout, 1, () => {}, () => {}));
  assert.equal(harness.calls.some(([m]) => m === 'setContentView:'), false);
  assert.ok(harness.calls.some(([m, recv, index]) => m === 'selectItemAtIndex:' && recv === POPUP_BUTTON && index === 1));
});

test('macOS control sizing maps 28pt forms to Regular (0), 30–32pt toolbars to Large (3), and refreshes sidebar glass on reveal', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  const { NATIVE_VIEW, GLASS_VIEW, SEGMENTS, POPUP_BUTTON, BACKING_LAYER } = harness.constants;
  assert.equal(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR }), true);
  const base = {
    x: 240, y: 80, width: 260, label: 'Period', selected: 'today', interactive: true,
    items: [{ value: 'today', title: 'Day' }, { value: 'month', title: 'Month' }]
  };
  api.syncToolbarControl(NATIVE_VIEW, 'periods', { ...base, height: 30 }, 1, () => {});
  assert.deepEqual(harness.calls.filter(([m]) => m === 'setControlSize:').at(-1), ['setControlSize:', SEGMENTS, 3]);
  api.syncToolbarControl(NATIVE_VIEW, 'periods', { ...base, height: 26 }, 1, () => {});
  assert.deepEqual(harness.calls.filter(([m]) => m === 'setControlSize:').at(-1), ['setControlSize:', SEGMENTS, 0]);
  api.syncToolbarControl(NATIVE_VIEW, 'periods', { ...base, height: 38 }, 1, () => {});
  assert.deepEqual(harness.calls.filter(([m]) => m === 'setControlSize:').at(-1), ['setControlSize:', SEGMENTS, 4]);

  // 28pt form pop-up dropdowns must stay Regular (0), not Large (3).
  const formDropdown = {
    x: 240, y: 120, width: 180, height: 28, label: 'Range', selected: '30',
    items: [{ value: '7', title: '7天' }, { value: '30', title: '30天' }]
  };
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'trendrange', formDropdown, 1, () => {}), true);
  assert.deepEqual(harness.calls.filter(([m, recv]) => m === 'setControlSize:' && recv === POPUP_BUTTON).at(-1),
    ['setControlSize:', POPUP_BUTTON, 0]);

  // Refreshing the sidebar glass clears the content layer, inherits live appearance,
  // forces layout/redraw, and invalidates the window shadow.
  const callsBeforeRefresh = harness.calls.length;
  assert.equal(refreshMacosGlass(win, { platform: 'darwin', api }), true);
  const refreshCalls = harness.calls.slice(callsBeforeRefresh);
  const { NATIVE_WINDOW, CONTENT_LAYER, CLEAR_CG_COLOR } = harness.constants;
  assert.ok(refreshCalls.some(([m, recv, val]) => m === 'setBackgroundColor:' && recv === CONTENT_LAYER && val === CLEAR_CG_COLOR));
  assert.ok(refreshCalls.some(([m, recv, val]) => m === 'setStyle:' && recv === GLASS_VIEW && val === 0));
  assert.ok(refreshCalls.some(([m, recv, val]) => m === 'setAppearance:' && recv === GLASS_VIEW && val === 0));
  assert.ok(refreshCalls.some(([m, recv, val]) => m === 'setNeedsLayout:' && recv === GLASS_VIEW && val === true));
  assert.ok(refreshCalls.some(([m, recv]) => m === 'layoutSubtreeIfNeeded' && recv === GLASS_VIEW));
  assert.ok(refreshCalls.some(([m, recv, val]) => m === 'setNeedsDisplay:' && recv === GLASS_VIEW && val === true));
  assert.ok(refreshCalls.some(([m, recv]) => m === 'invalidateShadow' && recv === NATIVE_WINDOW));

  assert.equal(syncMacosMinimizeBacking(win, { platform: 'darwin', api, cornerRadius: 26, getBackgroundHex: () => '#f5f5f7' }), true);
  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.ok(harness.calls.some(([m, recv, val]) => m === 'setCornerRadius:' && recv === BACKING_LAYER && val === 26));
});

test('deferred restoration waits for AppKit layout and ignores a closed window', async () => {
  for (const close of [false, true]) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true });
    const api = createMacosGlassApi(harness.koffi);
    const win = harness.makeWindow();
    let restores = 0;
    assert.ok(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR }));
    assert.ok(syncMacosMinimizeBacking(win, {
      platform: 'darwin', api, deferRestore: true, onRestore: () => restores++
    }));
    harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
    harness.postWindowNotification('NSWindowDidDeminiaturizeNotification');
    assert.equal(restores, 0);
    assert.ok(harness.getBackingStats().glassHidden);
    if (close) win.emitClosed();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(restores, close ? 0 : 1);
    if (!close) assert.equal(harness.getBackingStats().glassHidden, false);
  }
});

test('JiranSidebarBackdrop prefers Path A split-view host, reports Path B fallback modes, refreshes, and hides on minimize', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true, sidebarBackdrop: true, backdropModeCode: 1 });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  const { CONTENT_VIEW, CONTENT_LAYER, CLEAR_CG_COLOR, BACKDROP_VIEW, NATIVE_WINDOW } = harness.constants;

  assert.equal(applyMacosGlass(win, 'liquid-glass', {
    platform: 'darwin', api, sidebar: { x: 10, y: 10, width: 220, height: 700, radius: 16 }, zoomFactor: 1, generation: '26'
  }), true);
  assert.equal(macosGlassBackdropMode(win, { platform: 'darwin', api }), 'split-view');
  assert.equal(harness.getBackdropSuperview(), CONTENT_VIEW);
  assert.deepEqual(harness.backdropPayloads.at(-1), {
    x: 10, y: 30, width: 220, height: 700, radius: 16, floating: true
  });
  assert.ok(harness.calls.some(([m, recv, val]) => m === 'setBackgroundColor:' && recv === CONTENT_LAYER && val === CLEAR_CG_COLOR));
  assert.ok(harness.calls.some(([m, recv, view, pos]) =>
    m === 'addSubview:positioned:relativeTo:' && recv === CONTENT_VIEW && view === BACKDROP_VIEW && pos === -1));
  assert.ok(harness.calls.some(([m, recv, val]) => m === 'setAppearance:' && recv === BACKDROP_VIEW && val === 0));
  assert.ok(harness.calls.some(([m, recv]) => m === 'layoutSubtreeIfNeeded' && recv === BACKDROP_VIEW));
  assert.ok(harness.calls.some(([m, recv]) => m === 'invalidateShadow' && recv === NATIVE_WINDOW));

  // If AppKit falls back from split-view (1) to public Regular (3), refresh propagates it.
  harness.setBackdropModeCode(3);
  const beforeBackdropRefresh = harness.calls.length;
  assert.equal(refreshMacosGlass(win, { platform: 'darwin', api }), true);
  const backdropRefreshCalls = harness.calls.slice(beforeBackdropRefresh);
  assert.ok(backdropRefreshCalls.some(([m, recv]) => m === 'jiranRefreshBackdrop' && recv === BACKDROP_VIEW));
  assert.ok(backdropRefreshCalls.some(([m, recv, val]) => m === 'setBackgroundColor:' && recv === CONTENT_LAYER && val === CLEAR_CG_COLOR));
  assert.ok(backdropRefreshCalls.some(([m, recv]) => m === 'invalidateShadow' && recv === NATIVE_WINDOW));
  assert.equal(macosGlassBackdropMode(win, { platform: 'darwin', api }), 'regular-fallback');

  // Minimize backing hides the JiranSidebarBackdrop cleanly and unhides on deminiaturize.
  assert.equal(syncMacosMinimizeBacking(win, { platform: 'darwin', api, getBackgroundHex: () => '#f5f5f7' }), true);
  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.equal(harness.getBackingStats().backdropHidden, true);
  harness.postWindowNotification('NSWindowDidDeminiaturizeNotification');
  assert.equal(harness.getBackingStats().backdropHidden, false);

  win.emitClosed();
  assert.equal(harness.getBackdropReleased(), 1);
  assert.equal(harness.getBackdropSuperview(), 0n);
});

test('collapsing an edge-to-edge split sidebar keeps its host until window teardown', () => {
  const harness = createMockObjcHarness({ sidebarBackdrop: true, backdropModeCode: 1, enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  const { CONTENT_VIEW, BACKDROP_VIEW } = harness.constants;
  const options = { platform: 'darwin', api, generation: '27' };
  const expand = (width = 232) => applyMacosGlass(win, 'liquid-glass', {
    ...options, sidebar: { x: 0, y: 0, width, height: 740, radius: 0 }
  });
  const hide = () => hideMacosSplitSidebar(win, options);
  const hidden = () => harness.getBackingStats().backdropHidden;
  assert.equal(hide(), false);
  assert.ok(expand());
  assert.ok(syncMacosMinimizeBacking(win, options));
  for (const width of [232, 220, 232]) {
    assert.ok(hide());
    assert.ok(hide());
    refreshMacosGlass(win, options);
    assert.equal(hidden(), true);
    assert.equal(macosGlassBackdropMode(win, options), null);
    assert.equal(harness.getBackdropSuperview(), CONTENT_VIEW);
    assert.ok(expand(width));
    assert.equal(harness.backdropPayloads.at(-1).width, width);
    assert.equal(hidden(), false);
    assert.equal(macosGlassBackdropMode(win, options), 'split-view');
  }
  assert.equal(harness.calls.filter(([name, target]) => name === 'setHidden:' && target === BACKDROP_VIEW).length, 6);
  assert.equal(harness.getBackdropReleased(), 0);
  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.ok(hide());
  harness.postWindowNotification('NSWindowDidDeminiaturizeNotification');
  assert.equal(hidden(), true, 'restore must not reopen the sidebar');
  harness.postWindowNotification('NSWindowWillMiniaturizeNotification');
  assert.ok(expand());
  assert.equal(hidden(), true, 'minimize backing still covers the expanded sidebar');
  harness.postWindowNotification('NSWindowDidDeminiaturizeNotification');
  assert.equal(hidden(), false);
  assert.ok(hide());
  win.emitClosed();
  assert.equal(harness.getBackdropReleased(), 1);
  assert.equal(harness.getBackdropSuperview(), 0n);
});

test('edge-to-edge sidebar detachment and fallback preserve live toolbar actions', () => {
  for (const syncBackdropFails of [false, true]) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true, sidebarBackdrop: true, syncBackdropFails });
    const api = createMacosGlassApi(harness.koffi);
    const win = harness.makeWindow();
    const options = { platform: 'darwin', api, generation: '27' };
    const actions = [];
    const refresh = { x: 800, y: 10, width: 32, height: 32, label: 'Refresh' };
    assert.deepEqual(syncMacosToolbar(win, { refresh }, slot => actions.push(slot), null, { api, nativeZoom: 1 }), ['refresh']);
    const sidebar = { x: 0, y: 0, width: 210, height: 740, radius: 0 };
    assert.ok(applyMacosGlass(win, 'liquid-glass', { ...options, sidebar }));
    assert.deepEqual(harness.backdropPayloads.at(-1), { ...sidebar, floating: false });
    const split = macosGlassBackdropMode(win, options) === 'split-view';
    assert.equal(hideMacosSplitSidebar(win, options), split);
    harness.pressRefresh();
    clearMacosGlass(win, { ...options, keepToolbar: true, keepMinimizeBacking: true });
    harness.pressRefresh();
    assert.deepEqual(actions, ['refresh', 'refresh']);
    clearMacosGlass(win, options);
    harness.pressRefresh();
    assert.equal(actions.length, 2);
  }
});

test('direct NSGlassEffectView fallback uses public material only', () => {
  const harness = createMockObjcHarness();
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  assert.ok(applyMacosGlass(win, 'liquid-glass', { platform: 'darwin', api, sidebar: SIDEBAR }));
  assert.ok(refreshMacosGlass(win, { platform: 'darwin', api }));
  assert.equal(macosGlassBackdropMode(win, { platform: 'darwin', api }), 'regular-fallback');
  assert.equal(harness.calls.some(([name]) => /variant/i.test(name)), false);
});

test('JiranSidebarBackdrop sync failure falls back cleanly to direct NSGlassEffectView', () => {
  const harness = createMockObjcHarness({ sidebarBackdrop: true, syncBackdropFails: true });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();

  assert.equal(applyMacosGlass(win, 'liquid-glass', {
    platform: 'darwin', api, sidebar: { x: 10, y: 10, width: 220, height: 700, radius: 16 }, generation: '26'
  }), true);
  assert.equal(harness.getBackdropReleased(), 1);
  assert.equal(harness.getBackdropSuperview(), 0n);
  assert.equal(harness.getGlassSuperview(), harness.constants.CONTENT_VIEW);
  assert.equal(macosGlassBackdropMode(win, { platform: 'darwin', api }), 'regular-fallback');
});

test('split scroll moves existing glass without reconfiguring the lens or replaying selection', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true, segmentHeight: 24 });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, SEGMENTS } = harness.constants;
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  const base = { x: 320, y: 160, width: 150, height: 28, label: 'Columns', selected: 'compact',
    interactive: true, items: ['compact', 'full'].map(value => ({ value, title: value })) };
  const win = harness.makeWindow();
  const sync = patch => syncMacosToolbar(win, { columns: { ...base, ...patch } }, () => {}, null, { api, nativeZoom: 1 });
  assert.deepEqual(sync({}), ['columns']);
  const host = harness.constants.PERIOD_GLASS;
  const glassCalls = method => harness.calls.filter(([name, target]) => name === method && target === host);
  assert.deepEqual(glassCalls('setStyle:'), [['setStyle:', host, 0]]);
  assert.deepEqual(glassCalls('setContentView:'), [['setContentView:', host, SEGMENTS]]);
  assert.deepEqual(glassCalls('setCornerRadius:'), [['setCornerRadius:', host, 12]]);
  assert.deepEqual(harness.calls.find(([name]) => name === 'jiranFitGlassSlot:')[2].size, { width: 150, height: 28 });
  assert.deepEqual(glassCalls('setEffectIsInteractive:'), [['setEffectIsInteractive:', host, true]]);
  assert.deepEqual(harness.calls.filter(([name]) => name === 'setRole:'), [['setRole:', SEGMENTS, 1]]);
  const start = harness.calls.length;
  for (let i = 1; i <= 60; i++) sync({ y: 160 + i });
  const moves = harness.calls.slice(start);
  assert.equal(moves.filter(([name, target]) => name === 'setFrame:' && target === host).length, 60);
  assert.deepEqual(glassCalls('setFrame:').at(-1)[2], {
    origin: { x: 320, y: 740 - 220 - 28 + 2 }, size: { width: 150, height: 24 }
  });
  for (const method of ['selectedSegment', 'setEnabled:', 'jiranFitSlot:', 'jiranFitGlassSlot:', 'setRole:', 'setContentView:', 'setCornerRadius:', 'setEffectIsInteractive:', 'setSelectedSegment:', 'removeFromSuperview']) {
    assert.equal(moves.filter(([name]) => name === method).length, 0, method);
  }
  sync({ y: 221, selected: 'full', interactive: false });
  assert.deepEqual(glassCalls('setEffectIsInteractive:').map(call => call[2]), [true, false]);
  assert.ok(harness.calls.slice(start).some(([name, , value]) => name === 'setSelectedSegment:' && value === 1));
});

test('native moves preserve Retina positions, validate whole batches and leave tracking to AppKit', () => {
  for (const flipped of [true, false]) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true, segmentHeight: 24, scale: 2, flipped });
    const api = createMacosGlassApi(harness.koffi);
    const win = harness.makeWindow();
    const sync = layout => syncMacosToolbar(win, layout, () => {}, null, { api, nativeZoom: 1 });
    const base = { x: 320, y: 160, width: 150, height: 28 };
    const activity = { ...base, label: 'Active days', selected: 'all', interactive: true,
      items: ['all', 'year'].map(value => ({ value, title: value })) };
    assert.deepEqual(sync({ activity }), ['activity']);
    const start = harness.calls.length;
    const move = (patch, extra) => sync({ positions: { activity: { ...base, ...patch }, ...extra } });
    assert.equal(move({ y: 190 }, { heatmap: base }), false, 'a missing slot rejects all moves');
    for (const patch of [{ y: NaN }, { x: Infinity }, { width: 20 }, { y: 730 }, { y: -20 }]) {
      assert.equal(move(patch), false);
    }
    assert.equal(move({ y: 160.5 }), true);
    assert.equal(move({ y: 160.55 }), true, 'same physical pixel');
    assert.equal(move({ y: 160 }), true);
    const calls = harness.calls.slice(start);
    const frames = calls.filter(([name]) => name === 'setFrame:').map(([, , f]) => f.origin.y);
    assert.deepEqual(frames, flipped ? [162.5, 162] : [553.5, 554]);
    for (const method of ['selectedSegment', 'setSelectedSegment:', 'setEnabled:', 'setHidden:', 'setContentView:']) {
      assert.equal(calls.some(([name]) => name === method), false, method);
    }
    assert.deepEqual(sync({ scrolling: true }), []);
    assert.equal(move({ y: 190 }), false, 'a delayed position cannot reveal a pooled control');
  }
});

test('refreshMacosGlass resets appearance and lays out mounted toolbar controls even without a sidebar glass view', () => {
  const mac26 = createMockObjcHarness({ enableMinimizeBridge: true, nativeTabRole: false });
  const api26 = createMacosGlassApi(mac26.koffi);
  const win26 = mac26.makeWindow();
  assert.equal(api26.syncToolbarControl(mac26.constants.NATIVE_VIEW, 'theme', {
    x: 400, y: 180, width: 180, height: 28, label: 'Theme',
    items: [{ value: 'system', title: 'System' }, { value: 'dark', title: 'Dark' }],
    selected: 'dark'
  }, 1, () => {}, () => {}), true);
  assert.equal(api26.syncToolbarControl(mac26.constants.NATIVE_VIEW, 'periods', {
    x: 200, y: 10, width: 220, height: 32, label: 'Period',
    items: [{ value: 'today', title: 'Today' }, { value: 'week', title: 'Week' }],
    selected: 'today', interactive: true
  }, 1, () => {}, () => {}), true);

  const before26 = mac26.calls.length;
  assert.equal(refreshMacosGlass(win26, { platform: 'darwin', api: api26 }), true);
  const calls26 = mac26.calls.slice(before26);
  for (const recv of [mac26.constants.POPUP_BUTTON, mac26.constants.SEGMENTS]) {
    assert.ok(calls26.some(([m, r, val]) => m === 'setAppearance:' && r === recv && val === 0));
    assert.ok(calls26.some(([m, r, val]) => m === 'setNeedsLayout:' && r === recv && val === true));
    assert.ok(calls26.some(([m, r]) => m === 'layoutSubtreeIfNeeded' && r === recv));
    assert.ok(calls26.some(([m, r, val]) => m === 'setNeedsDisplay:' && r === recv && val === true));
  }

  // The same toolbar remains live when a sidebar is attached.
  const mac27 = createMockObjcHarness({ enableMinimizeBridge: true, nativeTabRole: true });
  const api27 = createMacosGlassApi(mac27.koffi);
  const win27 = mac27.makeWindow();
  assert.equal(applyMacosGlass(win27, 'liquid-glass', { platform: 'darwin', api: api27, sidebar: SIDEBAR }), true);
  assert.equal(api27.syncToolbarControl(mac27.constants.NATIVE_VIEW, 'periods', {
    x: 200, y: 10, width: 220, height: 32, label: 'Period',
    items: [{ value: 'today', title: 'Today' }, { value: 'week', title: 'Week' }],
    selected: 'today', interactive: true
  }, 1, () => {}, () => {}), true);

  const before27 = mac27.calls.length;
  assert.equal(refreshMacosGlass(win27, { platform: 'darwin', api: api27 }), true);
  const calls27 = mac27.calls.slice(before27);
  for (const recv of [mac27.constants.SEGMENTS]) {
    assert.ok(calls27.some(([m, r, val]) => m === 'setAppearance:' && r === recv && val === 0));
    assert.ok(calls27.some(([m, r]) => m === 'layoutSubtreeIfNeeded' && r === recv));
    assert.ok(calls27.some(([m, r, val]) => m === 'setNeedsDisplay:' && r === recv && val === true));
  }
});

test('syncMacosToolbar wraps cross-page switches in one CATransaction and reuses pooled controls until full clear', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true, nativeTabRole: false });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  win.webContents = { getZoomFactor: () => 1 };
  const { SEGMENTS, POPUP_BUTTON } = harness.constants;
  const selections = [];
  const onSelect = (slot, value) => selections.push([slot, value]);
  const refresh = { x: 1060, y: 10, width: 32, height: 32, label: 'Refresh', disabled: false, interactive: true };
  const periods = {
    x: 520, y: 10, width: 280, height: 32, label: 'Period', selected: 'today', interactive: true,
    items: [{ value: 'today', title: 'Day' }, { value: 'month', title: 'Month' }]
  };
  const theme = {
    x: 420, y: 180, width: 180, height: 28, label: 'Theme', selected: 'system',
    items: [{ value: 'system', title: 'System' }, { value: 'dark', title: 'Dark' }]
  };

  assert.deepEqual(syncMacosToolbar(win, { refresh, periods }, onSelect, () => {}, { api }), ['periods', 'refresh']);
  const beforeSwitch = harness.calls.length;
  assert.deepEqual(syncMacosToolbar(win, { refresh, theme }, onSelect, () => {}, { api }), ['theme', 'refresh']);
  const switchCalls = harness.calls.slice(beforeSwitch);

  // Batch is wrapped in one action-free CATransaction and hides retiring slots before attaching incoming ones.
  const beginIdx = switchCalls.findIndex(([m]) => m === 'begin');
  const disableIdx = switchCalls.findIndex(([m, , val]) => m === 'setDisableActions:' && val === true);
  const hidePeriodsIdx = switchCalls.findIndex(([m, recv, val]) => m === 'setHidden:' && recv === harness.constants.GLASS_VIEW && val === true);
  const addThemeIdx = switchCalls.findIndex(([m, , view]) => m === 'addSubview:positioned:relativeTo:' && view === POPUP_BUTTON);
  const commitIdx = switchCalls.findIndex(([m]) => m === 'commit');
  const flushIdx = switchCalls.findIndex(([m]) => m === 'flush');
  assert.ok(beginIdx >= 0 && disableIdx > beginIdx && hidePeriodsIdx > disableIdx);
  assert.ok(addThemeIdx > hidePeriodsIdx && commitIdx > addThemeIdx && flushIdx > commitIdx);
  assert.equal(harness.calls.filter(([m, recv]) => m === 'release' && recv === harness.constants.GLASS_VIEW).length, 0);

  // Hidden/pooled controls ignore stale action callbacks while off-page.
  harness.selectSegment(0);
  assert.deepEqual(selections, []);

  // Returning to the original page reuses the warm SEGMENTS instance and updates selection before unhiding.
  const beforeReturn = harness.calls.length;
  assert.deepEqual(syncMacosToolbar(win, { refresh, periods: { ...periods, selected: 'month' } }, onSelect, () => {}, { api }), ['periods', 'refresh']);
  const returnCalls = harness.calls.slice(beforeReturn);
  assert.equal(harness.calls.filter(([m, recv]) => m === 'init' && recv === SEGMENTS).length, 1);
  const setSelIdx = returnCalls.findIndex(([m, recv, val]) => m === 'setSelectedSegment:' && recv === SEGMENTS && val === 1);
  const unhidePeriodsIdx = returnCalls.findIndex(([m, recv, val]) => m === 'setHidden:' && recv === harness.constants.GLASS_VIEW && val === false);
  assert.ok(setSelIdx >= 0 && unhidePeriodsIdx > setSelIdx, 'selection state updates while hidden before reveal');
  harness.selectSegment(0);
  assert.deepEqual(selections, [['periods', 'today']]);

  // Empty layout (modals / theme veil / surface transitions) releases all pooled controls.
  assert.deepEqual(syncMacosToolbar(win, {}, onSelect, () => {}, { api }), []);
  assert.equal(harness.calls.filter(([m, recv]) => m === 'release' && recv === harness.constants.GLASS_VIEW).length, 1);
  assert.equal(harness.calls.filter(([m, recv]) => m === 'release' && recv === POPUP_BUTTON).length, 1);
});
