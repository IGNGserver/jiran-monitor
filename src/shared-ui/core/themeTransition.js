// Coordinated light/dark theme switching (View Transitions A1 cross-fade).
//
// Freezes scattered per-control CSS transitions on the exact swap frame via
// `html[data-theme-switching]`, marks `#app[data-theme-transitioning]` so quiet
// background refreshes wait until the cross-fade finishes, and uses Chromium's
// native View Transitions API to blend old and new GPU snapshots smoothly over
// 220ms. Under reduced motion (or when View Transitions is unavailable), falls
// back to a zero-lag atomic swap with no animation delay.

export const THEME_COMMIT_CAP_MS = 250;
export const THEME_TRANSITION_TIMEOUT_MS = 800;

export function resolveEffectiveTheme(pref = 'system', win = typeof window !== 'undefined' ? window : null) {
  if (pref === 'dark' || pref === 'light') return pref;
  const systemDark = Boolean(win?.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
  return systemDark ? 'dark' : 'light';
}

export function prefersReducedThemeMotion(
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null
) {
  const preference = doc?.documentElement?.dataset?.motion || 'system';
  if (preference === 'reduce') return true;
  if (preference === 'full') return false;
  return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

function nextFrame(win) {
  if (typeof win?.requestAnimationFrame === 'function') {
    return new Promise((resolve) => win.requestAnimationFrame(() => resolve()));
  }
  return Promise.resolve();
}

function flushStyle(doc, win) {
  const root = doc?.documentElement;
  if (!root || typeof win?.getComputedStyle !== 'function') return;
  try {
    void win.getComputedStyle(root).color;
  } catch {
    // Non-DOM test environments may omit computed styles.
  }
}

function boundedCommit(commit, capMs) {
  if (typeof commit !== 'function') return Promise.resolve(undefined);
  let promise;
  try {
    promise = Promise.resolve(commit());
  } catch {
    // The caller holds its own reference to the commit promise/error to surface
    // failures and roll back state; the transition itself must never hang.
    return Promise.resolve(undefined);
  }
  if (!Number.isFinite(capMs) || capMs <= 0) return promise.catch(() => undefined);
  let timer = null;
  return Promise.race([
    promise.catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(undefined), capMs);
    })
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

export function withFrozenThemeTransitions(
  fn,
  {
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null
  } = {}
) {
  const root = doc?.documentElement;
  root?.setAttribute?.('data-theme-switching', '');
  try {
    return fn?.();
  } finally {
    flushStyle(doc, win);
    if (typeof win?.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => {
        root?.removeAttribute?.('data-theme-switching');
      });
    } else {
      root?.removeAttribute?.('data-theme-switching');
    }
  }
}

export function createThemeTransitionController({
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  getAppRoot = () => doc?.getElementById?.('app') || null,
  commitCapMs = THEME_COMMIT_CAP_MS,
  timeoutMs = THEME_TRANSITION_TIMEOUT_MS
} = {}) {
  let sequence = 0;
  let active = false;
  let activeTransition = null;
  let cleanupTimer = null;

  function clearTimer() {
    if (cleanupTimer !== null) {
      clearTimeout(cleanupTimer);
      cleanupTimer = null;
    }
  }

  function finish(seq, onFinish) {
    if (seq !== sequence) return;
    clearTimer();
    active = false;
    activeTransition = null;
    doc?.documentElement?.removeAttribute?.('data-theme-switching');
    getAppRoot()?.removeAttribute?.('data-theme-transitioning');
    onFinish?.();
  }

  async function run({
    targetTheme = null,
    force = false,
    apply,
    commit,
    afterCommit,
    onFinish
  } = {}) {
    const root = doc?.documentElement;
    const currentTheme = root?.dataset?.theme || null;
    const visualChange = force || active || !targetTheme || targetTheme !== currentTheme;

    if (!visualChange) {
      apply?.();
      const commitResult = await boundedCommit(commit, commitCapMs);
      afterCommit?.(commitResult);
      onFinish?.();
      return { animated: false, skipped: true };
    }

    const seq = ++sequence;
    clearTimer();
    if (activeTransition && typeof activeTransition.skipTransition === 'function') {
      try { activeTransition.skipTransition(); } catch {}
      activeTransition = null;
    }

    active = true;
    const appRoot = getAppRoot();
    appRoot?.setAttribute?.('data-theme-transitioning', '');

    const executeUpdate = async () => {
      if (seq !== sequence) return;
      root?.setAttribute?.('data-theme-switching', '');
      apply?.();
      const commitResult = await boundedCommit(commit, commitCapMs);
      if (seq !== sequence) return;
      if (typeof afterCommit === 'function') {
        const hasAuthoritative = commitResult && (commitResult.resolvedTheme === 'light' || commitResult.resolvedTheme === 'dark');
        if (!hasAuthoritative) await nextFrame(win);
        if (seq !== sequence) return;
        afterCommit(commitResult);
      }
      flushStyle(doc, win);
    };

    const reduced = prefersReducedThemeMotion(doc, win);
    const canViewTransition = !reduced
      && typeof doc?.startViewTransition === 'function'
      && !doc?.hidden;

    if (!canViewTransition) {
      try {
        await executeUpdate();
      } finally {
        await nextFrame(win);
        finish(seq, onFinish);
      }
      return { animated: false, skipped: false };
    }

    let transition;
    try {
      transition = doc.startViewTransition(() => executeUpdate());
      activeTransition = transition;
    } catch {
      try {
        await executeUpdate();
      } finally {
        await nextFrame(win);
        finish(seq, onFinish);
      }
      return { animated: false, skipped: false };
    }

    cleanupTimer = setTimeout(() => finish(seq, onFinish), timeoutMs);
    Promise.resolve(transition?.finished).catch(() => {}).finally(() => finish(seq, onFinish));
    await Promise.resolve(transition?.updateCallbackDone).catch(() => {});
    return { animated: true, skipped: false };
  }

  return {
    run,
    isTransitioning: () => active
  };
}

const defaultController = createThemeTransitionController();

export function runThemeTransition(options) {
  return defaultController.run(options);
}

export function isThemeTransitioning() {
  return defaultController.isTransitioning();
}
