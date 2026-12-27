import { tr } from '../../../../shared-ui/core/viewContext.js';
import { dispatchAction } from '../../../../shared-ui/core/presentation.js';
import { rowCommand } from '../../../../shared-ui/core/workspaceActions.js';

// Project the display strings and action targets from the localized document.
// Native controls never receive the settings document, saved secrets or raw usage.
const deviceMore = '.device-list-row .row-action-menu > summary';
const fields = [
  deviceMore,
  'input[data-model-search]', 'input[data-usage-search]',
  '[data-desktop-group="connection"] fluent-text-input',
  '.member-checks fluent-button[data-member-action]',
  '[data-desktop-group="connection"] fluent-button[data-desktop-action]',
  '.fp-root fluent-button:not(.fp-segmented *, table *)', '.fp-root fluent-dropdown',
  '.fp-sheet input:not(.fp-reference-list *)'
].join(',');
const tables = '.model-workspace-table, .model-compare-table, .trends-breakdown-table, .mac-chart-details table, .fp-table';
const tableWrappers = '.table-scroll,.trends-table-wrap,.fp-table-wrap';
const text = element => element?.textContent.trim() || '';
const event = type => new Event(type, { bubbles: true });

function projectTable(node) {
  const headers = Array.from(node.tHead?.rows[0]?.cells || []);
  const rows = node.tBodies[0]?.rows;
  if (!headers.length || !rows?.length || rows.length > 2000) return;
  const sorts = headers.map(th => th.querySelector('[data-model-sort]'));
  const fingerprint = node.matches('.fp-table');
  const leadingWidth = node.closest('.mac-chart-details') ? 112 : 235;
  const columns = headers.map(th => {
    if (fingerprint) return { title: text(th), leading: true, width: th.cellIndex === 0 ? 172 : 142 };
    const leading = th.matches('.col-primary') || (!th.cellIndex && !th.matches('.col-check'));
    const width = th.matches('.col-check,.col-action') ? 64 : leading ? leadingWidth : 135;
    return { title: text(th), sort: th.getAttribute('aria-sort'), leading, width };
  });
  const copy = node.querySelector('[data-copy-model]');
  if (copy) columns.push({ title: copy.title, width: 64, leading: false });
  const targets = [];
  const data = Array.from(rows, row => {
    const actions = [];
    const cells = Array.from(row.cells, cell => {
      const button = cell.querySelector('[data-select-model], [data-compare-model], [data-fp-action="open-run"]');
      if (fingerprint) {
        actions.push(button);
        return button ? { text: text(button), action: 'open', menu: text(button), disabled: !!button.disabled }
          : { text: text(cell) };
      }
      actions.push(button);
      const sub = cell.querySelector('.model-num-sub, small');
      const trace = cell.querySelector('.trace-status');
      const title = sub ? cell.firstChild.textContent.trim() + ' · ' + text(sub)
        : trace ? text(button) + ' · ' + text(trace) : text(cell);
      const result = { text: title };
      if (cell.matches('.is-best')) result.best = true;
      if (button) {
        result.action = button.matches('input') ? 'check' : button.matches('[data-select-model]') ? 'open' : 'remove';
        result.hint = button.getAttribute('aria-label') || title;
        if (result.action === 'open') result.menu = tr('usage.details');
        if (result.action === 'check') result.menu = tr(button.checked ? 'analysis.removeCompare' : 'analysis.addCompare');
        result.checked = !!button.checked;
        result.disabled = !!button.disabled;
        const swatch = button.querySelector('.swatch');
        if (swatch) result.color = swatch.style.backgroundColor.match(/\d+/g)?.map(Number);
      }
      return result;
    });
    if (copy) {
      const target = row.querySelector('[data-copy-model]');
      actions.push(target);
      cells.push({ text: '', action: 'copy', menu: copy.title, hint: copy.title + ' · ' + target?.dataset.copyModel });
    }
    targets.push(actions);
    return cells;
  });
  // The comparison drawer is narrow. Keep removal and copy next to the
  // model name, including when the numeric columns scroll horizontally.
  if (copy && node.matches('.model-compare-table')) {
    sorts.push(null);
    for (const row of [columns, sorts, ...data, ...targets]) row.splice(1, 0, ...row.splice(-2));
  }
  if (fingerprint && node.querySelector('[data-fp-run-row]')) {
    // Keep the run detail action accessible alongside the date on narrow Macs.
    columns.at(-1).width = 84;
    for (const row of [columns, sorts, ...data, ...targets]) row.splice(1, 0, row.pop());
  }
  const label = node.getAttribute('aria-label') || node.parentElement.getAttribute('aria-label')
    || (fingerprint && text(node.closest('.fp-root').querySelector('[aria-selected="true"]')))
    || text(node.caption) || text(document.getElementById('model-compare-title')) || columns[0].title;
  return { item: { kind: 'table', label, table: { columns, rows: data } }, sorts, targets };
}

// Keep the device identity and command targets in the renderer. AppKit only
// needs the visible labels and a short-lived slot ID.
function projectDeviceMenu(node) {
  const row = node.closest('.device-list-row');
  const device = row?.querySelector('[data-select-device]');
  const buttons = [...node.parentElement.querySelectorAll('.row-action-popover fluent-button')];
  const commands = buttons.map(rowCommand);
  if (!device?.dataset.selectDevice || buttons.length !== 2 || buttons.some(button => button.hidden || !text(button))
    || commands[0]?.name !== 'rename-device' || commands[1]?.name !== 'delete-device'
    || commands.some(command => command.value !== device.dataset.selectDevice)) return;
  const label = [node.getAttribute('aria-label'), text(device.querySelector('.row-name'))].filter(Boolean).join(' · ');
  if (!label || label.length > 512) return;
  return { item: { kind: 'deviceMenu', label, options: buttons.map(text) }, commands };
}

function projectField(node) {
  const disabled = !!node.disabled || node.matches(':disabled, [disabled]');
  if (node.matches('fluent-button')) {
    const appearance = node.getAttribute('appearance');
    const item = { kind: 'button', label: text(node), primary: appearance === 'primary', disabled };
    if (node.closest('.fp-root')) {
      if (node.closest('.fp-profile')) item.primary = false;
      item.link = appearance === 'transparent';
      item.destructive = node.classList.contains('fp-danger');
    }
    return item;
  }
  const type = node.getAttribute('type');
  const kind = { password: 'secure', search: 'search', number: 'number' }[type] || 'text';
  const placeholder = node.getAttribute('placeholder') || '';
  const label = text(node.closest('label')?.querySelector('span')) || text(node) || placeholder;
  if (type === 'checkbox') return { kind: 'check', checked: node.checked, label, disabled };
  if (node.matches('fluent-dropdown')) {
    const choices = [...node.querySelectorAll('fluent-option')];
    const selected = choices.findIndex(option => option.value === node.value);
    if (selected < 0 || choices.length > 512 || node.multiple || node.isCombobox
      || choices.some(option => option.hidden || option.disabled)) return;
    // Selection is by index. Neither profile IDs nor stored credentials are
    // needed to draw an AppKit menu.
    return { kind: 'popup', options: choices.map(text), selected, label, disabled };
  }
  const item = { kind, label, placeholder, disabled, limit: kind === 'search' ? 256 : Math.max(0, node.maxLength || 0) };
  if (node.closest('[data-model-fingerprint-form]')) item.cancellable = true;
  if (kind !== 'secure') item.value = String(node.value ?? '');
  return item;
}

function release(entry) {
  entry.node.removeAttribute('data-workspace-native');
  entry.node.inert = false;
}

function route(entry, type, value) {
  const { node, item, targets, sorts } = entry;
  if (!node.isConnected || node.disabled || node.parentElement.closest('[inert], [hidden]')) return;
  if (type === 'cancel') {
    if (item.cancellable) dispatchAction('fingerprints', 'close-sheet');
    return;
  }
  if (item.kind === 'deviceMenu') {
    if (type !== 'select' || (value !== '0' && value !== '1') || !node.hasAttribute('data-workspace-native')) return;
    const live = projectDeviceMenu(node);
    const command = live?.commands[value];
    const original = entry.commands[value];
    if (command && command.name === original.name && command.value === original.value
      && live.item.options[value] === item.options[value]) dispatchAction('handleRowAction', command);
    return;
  }
  if (item.kind === 'table') {
    const [row, column] = value.split(',').map(Number);
    const target = type === 'cell' ? targets[row]?.[column] : type === 'sort' ? sorts[row] : null;
    if (target?.isConnected && node.contains(target) && !target.disabled) target.click();
    return;
  }
  if (item.kind === 'popup') {
    const index = Number(value);
    const choice = node.querySelectorAll('fluent-option')[index];
    if (type !== 'select' || !choice || choice.disabled || choice.hidden || item.options[index] !== text(choice)
      || node.value === choice.value) return;
    if (node.closest('[data-model-fingerprint-form]')) {
      dispatchAction('fingerprints', 'set-form-field', node.name, choice.value);
    } else if (node.hasAttribute('data-fp-schedule-interval')) {
      dispatchAction('fingerprints', 'set-schedule-interval', choice.value);
    } else if (node.hasAttribute('data-fp-insight-reference')) {
      dispatchAction('fingerprints', 'set-insight-reference', choice.value);
    } else if (node.dataset.fpRunFilter) {
      dispatchAction('fingerprints', 'set-run-filter', node.dataset.fpRunFilter, choice.value);
    } else if (node.dataset.fpAlertFilter) {
      dispatchAction('fingerprints', 'set-alert-filter', node.dataset.fpAlertFilter, choice.value);
    }
    return;
  }
  if (item.kind === 'check') {
    if (type === 'check' && (value === '1' || value === '0') && node.checked !== (value === '1')) node.click();
    return;
  }
  if (item.kind === 'button') {
    if (type !== 'click') return;
    if (node.matches('[data-fp-form-submit]')) node.closest('form')?.requestSubmit();
    else node.click();
    return;
  }
  if (type === 'input') {
    node.value = value;
    // AppKit already displays this edit. A value echo must not resend the table.
    if (item.kind !== 'secure') item.value = node.value;
    node.dispatchEvent(event('input'));
  } else if (type === 'change') {
    node.dispatchEvent(event('change'));
  }
}

export function installWorkspaceControls(bridge, available, own) {
  if (!bridge.setWorkspaceControls || !bridge.onWorkspaceControl) return;
  const main = document.querySelector('.main');
  const content = document.getElementById('content');
  const root = document.documentElement;
  const cache = new WeakMap();
  const sized = new Set();
  function restoreSize(wrapper) {
    wrapper.removeAttribute('data-table-viewport');
    wrapper.style.removeProperty('--mac-table-height');
    sized.delete(wrapper);
  }

  // Reserve a bounded document slot, even while it scrolls offscreen. Changing
  // height at either clip edge would feed back into scroll position.
  function sizeTables(candidates) {
    for (const wrapper of sized) {
      if (!wrapper.isConnected || !wrapper.querySelector(':scope > table')) restoreSize(wrapper);
    }
    for (const node of candidates) {
      if (!node.matches('table') || !node.parentElement.matches(tableWrappers)) continue;
      const wrapper = node.parentElement;
      const rows = node.tBodies[0]?.rows.length;
      if (!rows || rows > 2000) continue;
      const height = (32 + 32 * rows) + 'px';
      if (wrapper.style.getPropertyValue('--mac-table-height') !== height) {
        wrapper.style.setProperty('--mac-table-height', height);
        wrapper.setAttribute('data-table-viewport', '');
        sized.add(wrapper);
      }
    }
  }
  let active = new Map();
  let serial = 0;
  let pending = 0;
  let editing = 0;
  let lastFrames = '';
  let lastDark;
  let disposed = false;

  function endEditing() {
    if (!editing) return;
    editing = 0;
    content.removeAttribute('data-presentation-editing');
    content.dispatchEvent(event('focusout'));
  }

  function sync() {
    if (disposed) return;
    const next = new Map();
    const frames = [];
    const dark = root.dataset.theme === 'dark';
    const drawer = content.querySelector('.model-compare-drawer:not(.hidden) .drawer-body');
    const candidates = main.hasAttribute('data-native-overview') ? [] : content.querySelectorAll(fields + ',' + tables);
    if (active.size || sized.size) sizeTables(candidates);
    const modal = drawer && !Array.from(document.querySelectorAll('[aria-modal="true"]'))
      .some(dialog => !dialog.contains(drawer) && dialog.getClientRects().length)
      && !root.hasAttribute('data-surface-transition') && !root.hasAttribute('data-theme-veil')
      && !document.querySelector(':popover-open, dialog[open], .nav-open');
    let dirty = lastDark !== dark;
    if (candidates.length && (available() || modal)) {
      const viewport = (drawer || main).getBoundingClientRect();
      const headerBottom = content.querySelector('.usage-header-bar')?.getBoundingClientRect().bottom || 0;
      const tools = content.querySelector('.model-toolbar, .view-toolbar:has([data-usage-list-sort]), .trends-toolbar');
      const pinnedBottom = tools && getComputedStyle(tools).position === 'sticky'
        ? tools.getBoundingClientRect().bottom : 0;
      const floating = content.querySelector('.model-compare-bar')?.getBoundingClientRect();
      const top = Math.max(0, viewport.top, !drawer && !main.closest('.mac-workspace')
        ? document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0 : 0);
      const bottom = Math.min(innerHeight, viewport.bottom);
      for (const node of candidates) {
        if ((drawer && !drawer.contains(node)) || (document.hidden && node.closest('.fp-root'))) continue;
        // A closed details subtree can still report its last layout rectangle.
        // The visible summary is the one control in a closed device menu.
        const more = node.matches(deviceMore);
        const closed = node.closest('details:not([open])');
        if ((closed && (!more || closed !== node.parentElement)) || !node.checkVisibility({ visibilityProperty: true })) continue;
        if (node.parentElement.closest('[inert], [hidden], .hidden, [aria-hidden=true]') ||
            node.matches('[inert]:not([data-workspace-native])')) continue;
        const table = node.matches('table');
        const anchor = table && node.parentElement.matches(tableWrappers) ? node.parentElement : node;
        const rect = anchor.getBoundingClientRect();
        if (rect.width < (node.matches('input[type=checkbox]') ? 16 : 24) || rect.height < 16
          || rect.left < viewport.left - 1 || rect.right > viewport.right + 1) continue;
        let y = rect.top;
        let height = rect.height;
        if (node.matches('fluent-text-input')) {
          const input = node.shadowRoot?.querySelector('input');
          const inputRect = input?.getBoundingClientRect();
          height = inputRect?.height || Math.min(30, height);
          y = inputRect?.top ?? rect.bottom - height;
        }
        let start = top;
        let end = bottom;
        if (!drawer) {
          start = Math.max(start, headerBottom, tools?.contains(node) ? 0 : pinnedBottom);
          if (floating?.height) end = Math.min(end, floating.top);
        }
        const clip = Math.max(y, start);
        const edge = Math.min(y + height, end);
        if (edge <= clip) continue;
        const previous = Array.from(active.values()).find(entry => entry.node === node ||
          (node.matches('input[type=search]') && node.id && entry.node.id === node.id));
        let projection = cache.get(node);
        if (more) {
          if (document.hidden || document.activeElement === node || node.parentElement.open
            || clip > y || edge < y + height || rect.left < 0 || rect.right > innerWidth) continue;
          const hit = document.elementFromPoint(rect.x + rect.width / 2, y + height / 2);
          if (!node.parentElement.contains(hit)) continue;
          projection = projectDeviceMenu(node);
          if (!projection) continue;
        } else if (!table) {
          const item = projectField(node);
          if (!item) continue;
          // A draft started in the fallback stays there until cleared.
          if (item.kind === 'secure' && node.value && !previous) continue;
          if (item.kind === 'secure') item.reset = !node.value && previous?.hasDraft === true;
          if (document.activeElement === node) {
            continue;
          }
          projection = { item };
        } else if (!projection) {
          projection = projectTable(node);
          if (!projection) continue;
          cache.set(node, projection);
        }
        // A recycled row can retain the same title after its device changes.
        const sameTarget = !more || previous?.commands[0].value === projection.commands[0].value;
        const id = (sameTarget && previous?.id) || ++serial;
        if (!sameTarget) dirty = true;
        if (!previous || (table ? previous.item !== projection.item : JSON.stringify(previous.item) !== JSON.stringify(projection.item))) dirty = true;
        const entry = { ...projection, id, node, hasDraft: projection.item.kind === 'secure' && !!node.value };
        next.set(id, entry);
        frames.push({ id, x: rect.x, y, width: rect.width, height, top: clip, bottom: edge });
      }
    }
    if (active.size !== next.size) dirty = true;
    const key = JSON.stringify(frames);
    if (!dirty && key === lastFrames) return;
    if (!next.size && !active.size) return;
    const items = dirty ? Array.from(next.values(), ({ id, item }) => ({ id, ...item })) : undefined;
    const ok = (active.size || next.size) && bridge.setWorkspaceControls(next.size ? { frames, dark, items } : null);
    if (ok && !active.size) {
      sizeTables(candidates);
      if (sized.size) schedule();
    }
    if (!ok) {
      if (next.size) for (const wrapper of sized) restoreSize(wrapper);
      next.clear();
    }
    for (const [id, entry] of active) {
      if (next.get(id)?.node !== entry.node) release(entry);
    }
    for (const { node, item } of next.values()) {
      if (node.hasAttribute('data-workspace-native')) continue;
      node.dataset.workspaceNative = item.kind;
      node.inert = true;
    }
    active = next;
    if (!active.has(editing)) endEditing();
    lastFrames = ok ? key : '';
    lastDark = dark;
  }

  function schedule() {
    if (!pending && !disposed) pending = requestAnimationFrame(() => { pending = 0; sync(); });
  }

  own(bridge.onWorkspaceControl((id, type, value) => {
    const entry = active.get(id);
    if (!entry || !entry.node.isConnected) return;
    if (type === 'focus') {
      // Search hydration can replace results without ending the native editor.
      if (entry.item.kind === 'search') return;
      editing = id;
      content.setAttribute('data-presentation-editing', '');
    } else if (type === 'blur') {
      if (editing === id) endEditing();
    } else {
      route(entry, type, value);
      if (entry.item.kind === 'secure') entry.hasDraft = !!entry.node.value;
      schedule();
    }
  }));
  const changes = new MutationObserver(records => {
    for (const record of records) {
      const table = record.target.closest?.('table');
      if (table) cache.delete(table);
    }
    schedule();
  });
  changes.observe(content, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['disabled', 'open', 'hidden', 'aria-hidden', 'checked', 'aria-sort',
      'data-select-device', 'data-rename-device', 'data-delete-device'] });
  const size = new ResizeObserver(schedule);
  size.observe(main);
  size.observe(content);
  document.addEventListener('scroll', schedule, true);
  // Retire the secure field (including its field editor) before Chromium
  // suspends animation frames for a background window.
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('toggle', schedule, true);
  document.addEventListener('transitionend', schedule, true);
  document.addEventListener('transitioncancel', schedule, true);
  content.addEventListener('focusout', schedule);
  // Chromium can drop the DOM focus while the host window is inactive.
  window.addEventListener('focus', schedule);
  own(() => {
    disposed = true;
    changes.disconnect();
    size.disconnect();
    cancelAnimationFrame(pending);
    document.removeEventListener('scroll', schedule, true);
    document.removeEventListener('visibilitychange', sync);
    document.removeEventListener('toggle', schedule, true);
    document.removeEventListener('transitionend', schedule, true);
    document.removeEventListener('transitioncancel', schedule, true);
    content.removeEventListener('focusout', schedule);
    window.removeEventListener('focus', schedule);
    for (const wrapper of sized) restoreSize(wrapper);
    if (active.size) bridge.setWorkspaceControls(null);
    for (const entry of active.values()) release(entry);
    endEditing();
  });
  return sync;
}
