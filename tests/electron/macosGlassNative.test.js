'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { rangeAnchor, isRangeReturn } = require('../../src/electron/macosRange');

const {
  createMacosGlassApi,
  validateToolbarSlot,
  applyMacosGlass,
  refreshMacosGlass,
  macosGlassBackdropMode,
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
  const PERIOD_GLASS = 0x9203n;
  const SWIFT_TABS_CLASS = 0x9211n;
  const SWIFT_TABS = 0x9212n;
  const BAR_CLASS = 0x9231n;
  const BAR = 0x9232n;
  const BACKDROP_CLASS = 0x9220n;
  const BACKDROP_ALLOC = 0x9221n;
  const BACKDROP_VIEW = 0x9222n;
  let switchState = 0;
  let selectedSegment = -1;
  let swiftSelectedSegment = 0;
  const swiftPayloads = [];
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
  const swiftGlassTabs = options.swiftGlassTabs === true;
  const sidebarBackdrop = options.sidebarBackdrop === true;
  let backdropModeCode = options.backdropModeCode ?? 1;
  const syncBackdropFails = options.syncBackdropFails === true;
  const sidebarVariantSelector = options.sidebarVariantSelector || null;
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
            if (name === 'NSSegmentedControl') return SEGMENTS_CLASS;
            if (name === 'JiranGlassTabs') return swiftGlassTabs ? SWIFT_TABS_CLASS : 0n;
            if (name === 'JiranCompareBar') return BAR_CLASS;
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
            if (name === 'alloc' && recv === SWIFT_TABS_CLASS) return SWIFT_TABS;
            if (name === 'initWithFrame:' && recv === SWIFT_TABS) return SWIFT_TABS;
            if (name === 'alloc' && recv === BAR_CLASS) return BAR;
            if (name === 'initWithFrame:' && recv === BAR) return BAR;
            if (name === 'configure:' && recv === BAR) return true;
            if (name === 'actionIndex' && recv === BAR) return 2;
            if (name === 'configure:' && recv === SWIFT_TABS) {
              const raw = createdStrings.get(args[0]);
              const parsed = JSON.parse(raw);
              swiftPayloads.push(parsed);
              swiftSelectedSegment = parsed.selected;
              return true;
            }
            if (name === 'setSelectedSegment:' && recv === SWIFT_TABS) swiftSelectedSegment = args[0];
            if (name === 'selectedSegment' && recv === SWIFT_TABS) return swiftSelectedSegment;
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
              if (sidebarVariantSelector && targetSel === sidebarVariantSelector && recv === GLASS_VIEW) return true;
              if (targetSel === 'jiranRefreshBackdrop' && recv === BACKDROP_VIEW) return true;
              return [
                'instancesRespondToSelector:',
                'setStyle:',
                'setBorderShape:',
                'setInteractive:',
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
      SWITCH, SEGMENTS, SWIFT_TABS,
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
    removeFirstModel: () => methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, BAR),
    selectSegment(index) {
      selectedSegment = index;
      methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, SEGMENTS);
    },
    selectSwiftSegment(index) {
      swiftSelectedSegment = index;
      methodImps.get('jiranAction:')(OBSERVER_INSTANCE, 0n, SWIFT_TABS);
    },
    swiftPayloads,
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

test('chart and sync pane selectors use the same glass tabs as the reporting period', () => {
  for (const [slot, values] of Object.entries({ periods: ['today', 'month'], activity: ['all', 'year'], heatmap: ['tokens', 'cost'], sync: ['local', 'client'] })) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true });
    const api = createMacosGlassApi(harness.koffi);
    const { NATIVE_VIEW, PERIOD_GLASS, SEGMENTS } = harness.constants;
    api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
    const layout = { x: 330, y: 212, width: 155, height: 38, label: slot, selected: values[0],
      interactive: true, items: values.map(value => ({ value, title: value })) };
    const selected = [];
    assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, layout, 1, value => selected.push(value)));
    const last = name => harness.calls.filter(([method]) => method === name).at(-1);
    assert.deepEqual(last('setControlSize:'), ['setControlSize:', SEGMENTS, 4]);
    assert.deepEqual(last('setCornerRadius:'), ['setCornerRadius:', PERIOD_GLASS, 19]);
    assert.deepEqual(last('setRole:'), ['setRole:', SEGMENTS, 1]);
    assert.deepEqual(last('setContentView:'), ['setContentView:', PERIOD_GLASS, SEGMENTS]);
    harness.selectSegment(1);
    assert.deepEqual(selected, [values[1]]);
    assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, { ...layout, selected: values[1] }, 1, () => {}));
    assert.equal(harness.calls.filter(([method]) => method === 'setContentView:').length, 1);
    api.syncToolbarControl(NATIVE_VIEW, slot, null, 1, () => {});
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
  const { NATIVE_VIEW, GLASS_VIEW, SWITCH } = harness.constants;
  const actions = [];
  const sync = layouts => api.syncToolbar(NATIVE_VIEW, layouts, 1, slot => actions.push(slot), null, true);
  const columns = { x: 320, y: 120, width: 150, height: 38, label: 'Columns', selected: 'compact',
    items: ['compact', 'full'].map(value => ({ value, title: value })) };
  const toggle = { x: 250, y: 124, width: 54, height: 24, label: 'Compare', checked: true };
  assert.deepEqual(sync({ columns, compare: toggle }), ['columns', 'compare']);
  harness.selectSegment(1);
  const before = harness.calls.length;
  assert.deepEqual(sync({ style27: toggle, columns: { ...columns, width: 0 } }), ['style27']);
  const calls = harness.calls.slice(before);
  const mount = calls.findIndex(([name]) => name === 'addSubview:positioned:relativeTo:');
  for (const view of [GLASS_VIEW, SWITCH]) {
    const detach = calls.findIndex(([name, target]) => name === 'removeFromSuperview' && target === view);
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
  const sync = (models, split = true) => api.syncToolbarControl(NATIVE_VIEW, 'comparebar', {
    x: 100, y: 600, width: 640, height: 50, label: models.length + ' / 4', models,
    start: 'Compare', clear: models.length ? 'Clear' : '', remove: models.length ? 'Remove' : '', interactive: true
  }, 1, action => actions.push(action), null, split);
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
  assert.ok(sync([], false));
  assert.equal(count('setContentView:'), 2);
  assert.equal(count('removeFromSuperview'), 1);
});

test('settings use one system switch with no glass wrapper or overlay', () => {
  for (const slot of ['style27', 'login', 'hidden', 'tray', 'insecure']) {
    const harness = createMockObjcHarness({ enableMinimizeBridge: true });
    const api = createMacosGlassApi(harness.koffi);
    const { NATIVE_VIEW, CONTENT_VIEW, SWITCH } = harness.constants;
    api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
    const layout = { x: 640, y: 110, width: 40, height: 22, label: slot, checked: true, interactive: true };
    const calls = method => harness.calls.filter(([name]) => name === method);
    assert.ok(api.syncToolbarControl(NATIVE_VIEW, slot, layout, 1, () => {}));
    assert.deepEqual(calls('addSubview:positioned:relativeTo:').at(-1).slice(1, 3), [CONTENT_VIEW, SWITCH]);
    assert.deepEqual(calls('setState:').at(-1), ['setState:', SWITCH, 1]);
    api.syncToolbarControl(NATIVE_VIEW, slot, { ...layout, checked: false, interactive: false }, 1, () => {});
    assert.equal(calls('setContentView:').length, 0);
    assert.deepEqual(calls('setState:').at(-1), ['setState:', SWITCH, 0]);
    assert.equal(calls('addSubview:positioned:relativeTo:').filter(([, , view]) => view === SWITCH).length, 1);
    api.syncToolbarControl(NATIVE_VIEW, slot, null, 1, () => {});
  }
});

test('switch state and segmented choices are restricted to their own settings', () => {
  const slot = { x: 16, y: 32, width: 40, height: 22, label: 'Setting', checked: false };
  for (const name of ['tray', 'login', 'hidden', 'insecure', 'compare']) {
    assert.equal(validateToolbarSlot(name, slot), slot);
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
  for (const slot of ['device', 'provider', 'usagesort', 'modelsort', 'trenddevice', 'trendrange', 'trendmetric', 'trendstack',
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
  const { NATIVE_VIEW, PERIOD_GLASS, SEGMENTS } = harness.constants;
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
  assert.deepEqual(calls('setRole:').at(-1), ['setRole:', SEGMENTS, 1]);
  assert.deepEqual(calls('setSelectedSegment:').at(-1), ['setSelectedSegment:', SEGMENTS, 1]);
  assert.deepEqual(calls('setTrackingMode:').at(-1), ['setTrackingMode:', SEGMENTS, 0]);
  assert.deepEqual(calls('setContinuous:').at(-1), ['setContinuous:', SEGMENTS, false]);
  assert.deepEqual(calls('setSegmentDistribution:').at(-1), ['setSegmentDistribution:', SEGMENTS, 2]);
  harness.selectSegment(0);
  const scrolled = { ...layout, y: 44, selected: 'today', interactive: false };
  api.syncToolbarControl(NATIVE_VIEW, 'periods', scrolled, 1.25, select);
  assert.equal(calls('setContentView:').length, 1);
  assert.deepEqual(calls('setFrame:').at(-1), ['setFrame:', PERIOD_GLASS, {
    origin: { x: 300, y: 635 }, size: { width: 400, height: 50 }
  }]);
  assert.deepEqual(calls('setEffectIsInteractive:').at(-1), ['setEffectIsInteractive:', PERIOD_GLASS, false]);
  assert.equal(calls('setSelectedSegment:').length, 1, 'renderer acknowledgement never replays the release');
  harness.selectSegment(1);
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'periods', null, 1, select), false);
  harness.selectSegment(0);
  assert.deepEqual(choices, ['today', 'month']);
  assert.deepEqual(calls('release').at(-1), ['release', PERIOD_GLASS]);
});

test('zoom centers the split AppKit tab bezel without enlarging its glass rim', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, PERIOD_GLASS } = harness.constants;
  const layout = {
    x: 100, y: 100, width: 260, height: 38, label: 'Period', selected: 'today', interactive: true,
    items: [{ value: 'today', title: 'Day' }, { value: 'month', title: 'Month' }]
  };
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  assert.ok(api.syncToolbarControl(NATIVE_VIEW, 'periods', layout, 1.35, () => {}, null, true));
  const last = method => harness.calls.filter(([name]) => name === method).at(-1);
  assert.deepEqual(last('setFrame:'), ['setFrame:', PERIOD_GLASS, {
    origin: { x: 135, y: 560 }, size: { width: 351, height: 38 }
  }]);
  assert.deepEqual(last('setCornerRadius:'), ['setCornerRadius:', PERIOD_GLASS, 19]);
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

test('the split navigation button uses a glass circle and detaches when split mode ends', () => {
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, REFRESH_BUTTON } = harness.constants;
  const layout = { x: 96, y: 12, width: 32, height: 32, label: 'Menu' };
  let clicks = 0;
  const sync = split => api.syncToolbarControl(NATIVE_VIEW, 'navigation', layout, 1, () => { clicks++; }, null, split);
  assert.equal(sync(false), false);
  assert.equal(sync(true), true);
  assert.ok(harness.calls.some(([name, recv, value]) => name === 'setBorderShape:' && recv === REFRESH_BUTTON && value === 3));
  assert.ok(harness.calls.some(([name, recv, value]) => name === 'setBezelStyle:' && recv === REFRESH_BUTTON && value === 16));
  harness.pressRefresh();
  assert.equal(clicks, 1);
  assert.equal(sync(false), false);
  assert.ok(harness.calls.some(([name, recv]) => name === 'removeFromSuperview' && recv === REFRESH_BUTTON));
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

test('macOS 26 uses official SwiftUI segmented Picker inside JiranGlassTabs with hit-testing and safe-area fixes', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const swift = fs.readFileSync(path.join(__dirname, '../../native/macos/JiranGlassTabs.swift'), 'utf8');
  assert.match(swift, /GlassEffectContainer/);
  assert.match(swift, /\.pickerStyle\(\.segmented\)/);
  assert.doesNotMatch(swift, /withAnimation\(|\.glassEffectID\(/, 'SwiftUI owns tracking and release');
  assert.match(swift, /safeAreaRegions\s*=\s*\[\]/);
  assert.match(swift, /\.ignoresSafeArea\(\)/);
  assert.match(swift, /var mouseDownCanMoveWindow:\s*Bool\s*\{\s*false\s*\}/);
  assert.match(swift, /func acceptsFirstMouse\(for event:\s*NSEvent\?\)\s*->\s*Bool/);
  assert.match(swift, /override func layout\(\)/);
  assert.doesNotMatch(swift, /Capsule\(\)\s*\.fill/, 'must delegate segment selection rendering to Liquid Glass rather than painting a custom opaque fill');

  const harness = createMockObjcHarness({ enableMinimizeBridge: true, nativeTabRole: false, swiftGlassTabs: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, CONTENT_VIEW, GLASS_VIEW, SWIFT_TABS } = harness.constants;
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  assert.equal(harness.calls.some(([name, recv]) => name === 'jiranApplyContinuousCorners' && recv === GLASS_VIEW), false);
  assert.ok(harness.calls.some(([name, recv]) => name === 'layoutSubtreeIfNeeded' && recv === GLASS_VIEW));

  const chosen = [];
  const layout = {
    x: 260, y: 84, width: 280, height: 32, label: 'Usage', selected: 'tools', interactive: true,
    items: [{ value: 'tools', title: 'Tools' }, { value: 'models', title: 'Models' }]
  };
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'usage', layout, 1, v => chosen.push(v)), true);
  assert.equal(harness.calls.filter(([name]) => name === 'setContentView:').length, 0,
    'SwiftUI JiranGlassTabs must not be wrapped in a second NSGlassEffectView');
  assert.ok(harness.calls.some(([name, recv, view]) => name === 'addSubview:positioned:relativeTo:' && recv === CONTENT_VIEW && view === SWIFT_TABS));
  assert.equal(harness.calls.some(([name, recv]) => name === 'jiranFadeIn:' && recv === SWIFT_TABS), false,
    'native tabs must not replay a fade-in animation on page switches');
  assert.deepEqual(harness.swiftPayloads, [{
    titles: ['Tools', 'Models'], selected: 0, label: 'Usage', interactive: true, fontSize: 13, height: 32
  }]);

  // If the renderer ignores a native click and re-syncs the same layout, the stale
  // native selection must be reconciled back to the renderer's true selected index.
  harness.selectSwiftSegment(1);
  assert.deepEqual(chosen, ['models']);
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'usage', layout, 1, () => {}), true);
  assert.deepEqual(harness.calls.filter(([name]) => name === 'setSelectedSegment:').at(-1), ['setSelectedSegment:', SWIFT_TABS, 0]);

  // In-card 28pt tabs use 12pt labels on macOS 26.
  const cardLayout = {
    x: 260, y: 210, width: 120, height: 28, label: 'Activity', selected: 'all', interactive: true,
    items: [{ value: 'all', title: '全部' }, { value: 'year', title: '近一年' }]
  };
  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'activity', cardLayout, 1, () => {}), true);
  assert.equal(harness.swiftPayloads.at(-1).fontSize, 12);

  assert.equal(api.syncToolbarControl(NATIVE_VIEW, 'usage', { ...layout, selected: 'models', interactive: false }, 1, () => {}), true);
  assert.deepEqual(harness.calls.filter(([name]) => name === 'setInteractive:').at(-1), ['setInteractive:', SWIFT_TABS, false]);
  api.syncToolbarControl(NATIVE_VIEW, 'usage', null, 1, () => {});
  assert.deepEqual(harness.calls.filter(([name]) => name === 'release').at(-1), ['release', SWIFT_TABS]);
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

  // If AppKit falls back from split-view (1) to Sidebar variant (2) or public Regular (3), refresh propagates it.
  harness.setBackdropModeCode(2);
  const beforeBackdropRefresh = harness.calls.length;
  assert.equal(refreshMacosGlass(win, { platform: 'darwin', api }), true);
  const backdropRefreshCalls = harness.calls.slice(beforeBackdropRefresh);
  assert.ok(backdropRefreshCalls.some(([m, recv]) => m === 'jiranRefreshBackdrop' && recv === BACKDROP_VIEW));
  assert.ok(backdropRefreshCalls.some(([m, recv, val]) => m === 'setBackgroundColor:' && recv === CONTENT_LAYER && val === CLEAR_CG_COLOR));
  assert.ok(backdropRefreshCalls.some(([m, recv]) => m === 'invalidateShadow' && recv === NATIVE_WINDOW));
  assert.equal(macosGlassBackdropMode(win, { platform: 'darwin', api }), 'sidebar-variant');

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

test('direct NSGlassEffectView Path B applies Sidebar (16) / AbuttedSidebar (17) variant and re-applies on refresh', () => {
  const harness = createMockObjcHarness({ sidebarVariantSelector: 'set_variant:' });
  const api = createMacosGlassApi(harness.koffi);
  const win = harness.makeWindow();
  const { CONTENT_VIEW, GLASS_VIEW } = harness.constants;

  // macOS 26 floating sidebar -> Sidebar variant 16, configured before attaching.
  assert.equal(applyMacosGlass(win, 'liquid-glass', {
    platform: 'darwin', api, sidebar: { x: 10, y: 10, width: 220, height: 700, radius: 16 }, generation: '26'
  }), true);
  assert.equal(macosGlassBackdropMode(win, { platform: 'darwin', api }), 'sidebar-variant');
  assert.deepEqual(harness.calls.filter(([m]) => m === 'set_variant:').at(-1), ['set_variant:', GLASS_VIEW, 16]);
  const initialVariantIdx = harness.calls.findIndex(([m, recv, val]) => m === 'set_variant:' && recv === GLASS_VIEW && val === 16);
  const initialAddIdx = harness.calls.findIndex(([m, recv, view]) => m === 'addSubview:positioned:relativeTo:' && recv === CONTENT_VIEW && view === GLASS_VIEW);
  assert.ok(initialVariantIdx >= 0 && initialVariantIdx < initialAddIdx, 'Sidebar variant should be configured before attaching to contentView');

  // Refreshing after focus/theme changes re-applies variant 16 after setStyle: 0.
  const beforeRefresh = harness.calls.length;
  assert.equal(refreshMacosGlass(win, { platform: 'darwin', api }), true);
  const refreshCalls = harness.calls.slice(beforeRefresh);
  const styleIdx = refreshCalls.findIndex(([m, recv, val]) => m === 'setStyle:' && recv === GLASS_VIEW && val === 0);
  const variantIdx = refreshCalls.findIndex(([m, recv, val]) => m === 'set_variant:' && recv === GLASS_VIEW && val === 16);
  assert.ok(styleIdx >= 0 && variantIdx > styleIdx, 'Sidebar variant must be re-applied after setStyle: 0 on refresh');

  // macOS 27 edge-to-edge sidebar -> AbuttedSidebar variant 17.
  assert.equal(applyMacosGlass(win, 'liquid-glass', {
    platform: 'darwin', api, sidebar: { x: 0, y: 0, width: 224, height: 740, radius: 0 }, generation: '27'
  }), true);
  assert.deepEqual(harness.calls.filter(([m]) => m === 'set_variant:').at(-1), ['set_variant:', GLASS_VIEW, 17]);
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
  const harness = createMockObjcHarness({ enableMinimizeBridge: true });
  const api = createMacosGlassApi(harness.koffi);
  const { NATIVE_VIEW, PERIOD_GLASS } = harness.constants;
  api.apply(NATIVE_VIEW, 'liquid-glass', { sidebar: SIDEBAR });
  const base = { x: 320, y: 160, width: 150, height: 38, label: 'Columns', selected: 'compact',
    interactive: true, items: ['compact', 'full'].map(value => ({ value, title: value })) };
  const sync = patch => api.syncToolbar(NATIVE_VIEW, { columns: { ...base, ...patch } }, 1, () => {}, null, true);
  assert.deepEqual(sync({}), ['columns']);
  const start = harness.calls.length;
  for (let i = 1; i <= 60; i++) sync({ y: 160 + i });
  const moves = harness.calls.slice(start);
  assert.equal(moves.filter(([name, target]) => name === 'setFrame:' && target === PERIOD_GLASS).length, 60);
  for (const method of ['setCornerRadius:', 'setEffectIsInteractive:', 'setSelectedSegment:', 'removeFromSuperview']) {
    assert.equal(moves.filter(([name]) => name === method).length, 0, method);
  }
  sync({ y: 221, selected: 'full', interactive: false });
  assert.ok(harness.calls.slice(start).some(([name, , value]) => name === 'setEffectIsInteractive:' && !value));
  assert.ok(harness.calls.slice(start).some(([name, , value]) => name === 'setSelectedSegment:' && value === 1));
});
