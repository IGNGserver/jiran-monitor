// AppKit controls are siblings of the web view. Changing the position of
// a web view ancestor would leave those controls behind during navigation.
export function installMacMotion() {
  const content = document.getElementById('content');
  if (!content || document.body?.dataset?.windowSurface === 'vibrancy') return;
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const motionEnabled = () => {
    const preference = document.documentElement.dataset.motion;
    return preference !== 'reduce' && (preference === 'full' || !system.matches);
  };
  let active;
  let previous;
  let settingsSection;

  function reveal(element, duration) {
    active?.cancel();
    active = undefined;
    if (!element || !motionEnabled()) return;
    // Keep the incoming text readable even on rapid keyboard navigation.
    const animation = element.animate([{ opacity: 0.5 }, { opacity: 1 }], {
      duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)'
    });
    active = animation;
    animation.onfinish = animation.oncancel = () => {
      if (active === animation) active = undefined;
    };
  }

  function syncMotion() {
    if (!motionEnabled()) active?.cancel();
  }
  system.addEventListener('change', syncMotion);
  new MutationObserver(syncMotion).observe(document.documentElement, { attributeFilter: ['data-motion'] });

  content.addEventListener('workspace-rendered', ({ detail: { view, quiet } }) => {
    const panel = view === 'usage' && content.querySelector('.usage-tabpanel');
    const tab = panel ? panel.getAttribute('aria-labelledby') : '';
    const detail = Boolean(panel && panel.querySelector('.model-detail-view'));
    const selected = content.querySelector('[data-select-tool][aria-pressed="true"], [data-select-device][aria-current="true"]');
    const selection = selected?.dataset.selectTool || selected?.dataset.selectDevice;
    const last = previous;
    previous = { view, tab, detail, selection };
    settingsSection = content.querySelector('.settings-sections > :not([hidden])')?.id;

    if (!last || quiet) return;
    if (last.view !== view) {
      reveal(panel || content, 155);
    } else if (tab && last.tab && (last.tab !== tab || last.detail !== detail)) {
      reveal(panel, 140);
    } else if (selection && last.selection && selection !== last.selection) {
      reveal(content.querySelector(':is(.tools-layout, .devices-layout) > .panel:last-child'), 125);
    }
  });

  content.addEventListener('settings-section-change', ({ target }) => {
    if (settingsSection === target.id) return;
    settingsSection = target.id;
    reveal(target, 140);
  });
}
