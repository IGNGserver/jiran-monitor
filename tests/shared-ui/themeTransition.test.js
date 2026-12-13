'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  createThemeTransitionController,
  prefersReducedThemeMotion,
  resolveEffectiveTheme,
  withFrozenThemeTransitions
} = require('../../src/shared-ui/core/themeTransition.js');

const ROOT = path.join(__dirname, '..', '..');

function makeElement(initialDataset = {}) {
  const attrs = new Map();
  return {
    dataset: { ...initialDataset },
    attrs,
    setAttribute(name, value) { attrs.set(name, String(value)); },
    removeAttribute(name) { attrs.delete(name); },
    hasAttribute(name) { return attrs.has(name); }
  };
}

function makeEnv({ theme = 'light', motion = 'system', reducedMedia = false, darkMedia = false, withViewTransition = true } = {}) {
  const root = makeElement({ theme, motion });
  const appRoot = makeElement();
  const transitions = [];
  const frames = [];
  let computedStyleReads = 0;

  const doc = {
    hidden: false,
    documentElement: root,
    getElementById: (id) => (id === 'app' ? appRoot : null),
    ...(withViewTransition ? {
      startViewTransition(callback) {
        let resolveFinished;
        let skipped = false;
        const finished = new Promise((resolve) => { resolveFinished = resolve; });
        const updateCallbackDone = Promise.resolve().then(() => callback());
        const record = {
          updateCallbackDone,
          finished,
          get skipped() { return skipped; },
          skipTransition() {
            skipped = true;
            resolveFinished();
          },
          finish() { resolveFinished(); }
        };
        transitions.push(record);
        return record;
      }
    } : {})
  };

  const win = {
    matchMedia(query) {
      if (query === '(prefers-color-scheme: dark)') return { matches: darkMedia };
      if (query === '(prefers-reduced-motion: reduce)') return { matches: reducedMedia };
      return { matches: false };
    },
    getComputedStyle() {
      computedStyleReads += 1;
      return { color: 'rgb(0, 0, 0)' };
    },
    requestAnimationFrame(cb) {
      frames.push(cb);
      return frames.length;
    }
  };

  const flushFrames = () => {
    while (frames.length > 0) frames.shift()();
  };

  return {
    doc,
    win,
    root,
    appRoot,
    transitions,
    flushFrames,
    computedStyleReads: () => computedStyleReads
  };
}

test('resolveEffectiveTheme and prefersReducedThemeMotion honor explicit overrides before media queries', () => {
  const darkWin = { matchMedia: (q) => ({ matches: q.includes('dark') || q.includes('reduce') }) };
  const lightWin = { matchMedia: () => ({ matches: false }) };

  assert.equal(resolveEffectiveTheme('light', darkWin), 'light');
  assert.equal(resolveEffectiveTheme('dark', lightWin), 'dark');
  assert.equal(resolveEffectiveTheme('system', darkWin), 'dark');
  assert.equal(resolveEffectiveTheme('system', lightWin), 'light');

  assert.equal(prefersReducedThemeMotion({ documentElement: { dataset: { motion: 'reduce' } } }, lightWin), true);
  assert.equal(prefersReducedThemeMotion({ documentElement: { dataset: { motion: 'full' } } }, darkWin), false);
  assert.equal(prefersReducedThemeMotion({ documentElement: { dataset: { motion: 'system' } } }, darkWin), true);
  assert.equal(prefersReducedThemeMotion({ documentElement: { dataset: { motion: 'system' } } }, lightWin), false);
});

test('no-op theme change skips View Transition while still applying and committing', async () => {
  const env = makeEnv({ theme: 'dark' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });
  const events = [];

  const result = await controller.run({
    targetTheme: 'dark',
    apply: () => events.push('apply'),
    commit: async () => events.push('commit'),
    onFinish: () => events.push('finish')
  });

  assert.deepEqual(result, { animated: false, skipped: true });
  assert.equal(env.transitions.length, 0);
  assert.deepEqual(events, ['apply', 'commit', 'finish']);
  assert.equal(controller.isTransitioning(), false);
});

test('View Transitions A1 freezes transitions on swap, awaits commit, and cleans up on finish', async () => {
  const env = makeEnv({ theme: 'light' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });
  const observed = [];

  let finishedCount = 0;
  const result = await controller.run({
    targetTheme: 'dark',
    apply: () => {
      observed.push({
        step: 'apply',
        switching: env.root.hasAttribute('data-theme-switching'),
        transitioning: env.appRoot.hasAttribute('data-theme-transitioning')
      });
      env.root.dataset.theme = 'dark';
    },
    commit: async () => {
      observed.push({
        step: 'commit',
        theme: env.root.dataset.theme,
        switching: env.root.hasAttribute('data-theme-switching')
      });
    },
    onFinish: () => { finishedCount += 1; }
  });

  assert.deepEqual(result, { animated: true, skipped: false });
  assert.equal(env.transitions.length, 1);
  assert.deepEqual(observed, [
    { step: 'apply', switching: true, transitioning: true },
    { step: 'commit', theme: 'dark', switching: true }
  ]);
  assert.ok(env.computedStyleReads() >= 1);
  // Still frozen/transitioning until the compositor fade finishes.
  assert.equal(controller.isTransitioning(), true);
  assert.equal(env.root.hasAttribute('data-theme-switching'), true);
  assert.equal(env.appRoot.hasAttribute('data-theme-transitioning'), true);
  assert.equal(finishedCount, 0);

  env.transitions[0].finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.isTransitioning(), false);
  assert.equal(env.root.hasAttribute('data-theme-switching'), false);
  assert.equal(env.appRoot.hasAttribute('data-theme-transitioning'), false);
  assert.equal(finishedCount, 1);
});

test('rapid consecutive switches cancel the prior transition without clearing the newer state', async () => {
  const env = makeEnv({ theme: 'light' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });

  await controller.run({
    targetTheme: 'dark',
    apply: () => { env.root.dataset.theme = 'dark'; }
  });
  const first = env.transitions[0];
  assert.equal(controller.isTransitioning(), true);

  await controller.run({
    targetTheme: 'light',
    apply: () => { env.root.dataset.theme = 'light'; }
  });
  const second = env.transitions[1];
  assert.equal(first.skipped, true, 'superseding transition skips the previous ViewTransition');

  // Even after microtasks for `first.finished` drain, the second transition remains active.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.isTransitioning(), true);
  assert.equal(env.root.hasAttribute('data-theme-switching'), true);
  assert.equal(env.appRoot.hasAttribute('data-theme-transitioning'), true);

  second.finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.isTransitioning(), false);
  assert.equal(env.root.hasAttribute('data-theme-switching'), false);
  assert.equal(env.appRoot.hasAttribute('data-theme-transitioning'), false);
});

test('slow commits are capped inside View Transitions and stalled finished promises hit the safety timeout', async () => {
  const env = makeEnv({ theme: 'light' });
  const controller = createThemeTransitionController({
    doc: env.doc,
    win: env.win,
    commitCapMs: 25,
    timeoutMs: 45
  });

  let finishCalls = 0;
  const started = Date.now();
  await controller.run({
    targetTheme: 'dark',
    apply: () => { env.root.dataset.theme = 'dark'; },
    commit: () => new Promise(() => {}),
    onFinish: () => { finishCalls += 1; }
  });
  assert.ok(Date.now() - started < 200, 'update callback must not stall on an unresolving commit');

  await new Promise((resolve) => setTimeout(resolve, 75));
  assert.equal(controller.isTransitioning(), false);
  assert.equal(env.root.hasAttribute('data-theme-switching'), false);
  assert.equal(env.appRoot.hasAttribute('data-theme-transitioning'), false);
  assert.equal(finishCalls, 1);
});

test('reduced motion bypasses View Transitions while still freezing transitions during the swap', async () => {
  const env = makeEnv({ theme: 'light', motion: 'reduce' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });
  let sawFreeze = false;

  const pending = controller.run({
    targetTheme: 'dark',
    apply: () => {
      sawFreeze = env.root.hasAttribute('data-theme-switching');
      env.root.dataset.theme = 'dark';
    }
  });
  await new Promise((resolve) => setImmediate(resolve));
  env.flushFrames();
  const result = await pending;

  assert.deepEqual(result, { animated: false, skipped: false });
  assert.equal(env.transitions.length, 0);
  assert.equal(sawFreeze, true);
  assert.equal(env.root.hasAttribute('data-theme-switching'), false);
  assert.equal(env.appRoot.hasAttribute('data-theme-transitioning'), false);
});

test('afterCommit waits a frame after commit before applying system-resolved theme', async () => {
  const env = makeEnv({ theme: 'light', motion: 'reduce' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });
  const steps = [];

  const pending = controller.run({
    targetTheme: null,
    force: true,
    apply: () => steps.push('apply'),
    commit: async () => steps.push('commit'),
    afterCommit: () => {
      steps.push(env.root.hasAttribute('data-theme-switching') ? 'afterCommit:frozen' : 'afterCommit:unfrozen');
      env.root.dataset.theme = 'dark';
    }
  });

  await new Promise((resolve) => setImmediate(resolve));
  // First frame triggers afterCommit; second frame finishes cleanup.
  env.flushFrames();
  await new Promise((resolve) => setImmediate(resolve));
  env.flushFrames();
  await pending;

  assert.deepEqual(steps, ['apply', 'commit', 'afterCommit:frozen']);
  assert.equal(env.root.dataset.theme, 'dark');
  assert.equal(env.root.hasAttribute('data-theme-switching'), false);
});

test('withFrozenThemeTransitions freezes during rollback and releases on the next frame', () => {
  const env = makeEnv({ theme: 'dark' });
  let sawSwitching = false;
  withFrozenThemeTransitions(() => {
    sawSwitching = env.root.hasAttribute('data-theme-switching');
    env.root.dataset.theme = 'light';
  }, { doc: env.doc, win: env.win });
  assert.equal(sawSwitching, true);
  assert.equal(env.root.hasAttribute('data-theme-switching'), true);
  env.flushFrames();
  assert.equal(env.root.hasAttribute('data-theme-switching'), false);
});

test('authoritative commit resolvedTheme invokes afterCommit immediately without stale 1-frame wait', async () => {
  const env = makeEnv({ theme: 'light', motion: 'reduce' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });
  const seen = [];

  const pending = controller.run({
    targetTheme: null,
    force: true,
    apply: () => seen.push('apply'),
    commit: async () => ({ theme: 'system', resolvedTheme: 'dark' }),
    afterCommit: (committed) => {
      seen.push(['afterCommit', committed?.resolvedTheme]);
      env.root.dataset.theme = committed?.resolvedTheme || 'light';
    }
  });

  await new Promise((resolve) => setImmediate(resolve));
  // Only the cleanup frame is needed because afterCommit already ran immediately.
  assert.deepEqual(seen, ['apply', ['afterCommit', 'dark']]);
  assert.equal(env.root.dataset.theme, 'dark');
  env.flushFrames();
  await pending;
  assert.equal(controller.isTransitioning(), false);
});

test('rapid toggle back to original theme while in-flight supersedes the prior transition cleanly', async () => {
  const env = makeEnv({ theme: 'light' });
  const controller = createThemeTransitionController({ doc: env.doc, win: env.win });
  let resolveFirstCommit;
  const applied = [];

  const firstRun = controller.run({
    targetTheme: 'dark',
    apply: () => { applied.push('dark'); env.root.dataset.theme = 'dark'; },
    commit: () => new Promise((resolve) => { resolveFirstCommit = resolve; }),
    afterCommit: () => { applied.push('stale-after-commit'); env.root.dataset.theme = 'dark'; }
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.isTransitioning(), true);

  // Immediately toggle back to 'light' while the first transition is still active.
  await controller.run({
    targetTheme: 'light',
    apply: () => { applied.push('light'); env.root.dataset.theme = 'light'; },
    commit: async () => ({ theme: 'light', resolvedTheme: 'light' }),
    afterCommit: (res) => { applied.push(`final:${res?.resolvedTheme}`); env.root.dataset.theme = res?.resolvedTheme; }
  });
  assert.equal(env.transitions.length, 2);
  assert.equal(env.transitions[0].skipped, true);

  // Even when the stale first commit resolves later, its afterCommit must be ignored.
  resolveFirstCommit({ theme: 'dark', resolvedTheme: 'dark' });
  await firstRun;
  env.transitions[1].finish();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(env.root.dataset.theme, 'light');
  assert.ok(!applied.includes('stale-after-commit'));
  assert.equal(controller.isTransitioning(), false);
});

test('shared UI and web shell wire A1 View Transitions and pre-hydration theme bootstrap cleanly', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src', 'shared-ui', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'src', 'shared-ui', 'styles', 'app.css'), 'utf8');
  const webBoot = fs.readFileSync(path.join(ROOT, 'src', 'hub', 'web', 'js', 'boot.js'), 'utf8');

  const mediaListeners = [...app.matchAll(/matchMedia\('\(prefers-color-scheme: dark\)'\)\.addEventListener\('change'/g)];
  assert.equal(mediaListeners.length, 1, 'prefers-color-scheme change listener must be registered once');
  assert.match(app, /data-theme-transitioning/, 'quiet renders must pause while a theme transition is active');
  assert.match(app, /desktop\?\.awaitThemeReady/, 'contentReady must wait for desktop theme readiness');
  assert.match(app, /themeMutationSeq/, 'rapid desktop theme writes must be guarded by a monotonic sequence');
  assert.match(app, /pendingSystemThemeReconcile/, 'matchMedia changes during active transitions must reconcile instead of being dropped');
  assert.match(app, /reconcileThemeAfterTransition/, 'transitions must reconcile authoritative theme on finish');
  assert.match(app, /applyLocale\(\{\s*render:\s*false\s*\}\)/, 'init must avoid a redundant pre-chrome render during locale boot');
  assert.match(app, /isSurfaceTransitionEntering\(\)/, 'hidden entering replacement windows must still render before signaling contentReady');
  assert.match(app, /previousSettings\.effectiveWindowSurface\s*\|\|\s*previousSettings\.windowSurface/, 'surface change check must read effectiveWindowSurface');
  assert.match(app, /runHostThemeTransition/, 'desktop host may provide a coordinated theme transition');

  assert.match(css, /html:not\(\[data-theme\]\)/, 'dark systems avoid a pre-hydration light flash');
  assert.match(css, /html\[data-theme-switching\]\s*\*[\s\S]*transition:\s*none\s*!important/);
  assert.match(css, /::view-transition-old\(root\)[\s\S]*mix-blend-mode:\s*normal/);
  assert.match(css, /::view-transition-new\(root\)[\s\S]*200ms[\s\S]*mix-blend-mode:\s*normal/);

  assert.ok(
    webBoot.indexOf('document.documentElement.dataset.theme') < webBoot.indexOf("await import('/ui/app.js')"),
    'web boot applies stored theme synchronously before importing the shared UI'
  );
});
