import { installNativeMenus } from '../nativeMenus.js';
import { anchorMoved } from './macosFilter.js';
import { tr } from '../../../../shared-ui/core/viewContext.js';
import { rowCommand } from '../../../../shared-ui/core/workspaceActions.js';
import { dispatchAction } from '../../../../shared-ui/core/presentation.js';

// Resolve the row under the pointer, even when a different row is selected.
// Only surface commands already available on this row, with their live state.
function rowContext(target) {
  const row = target.closest('.device-list-row, .model-data-row');
  const node = row?.querySelector('[data-select-device], [data-select-model]');
  if (!node) return;
  const { selectDevice, selectModel } = node.dataset;
  const commands = [{
    node, label: tr('usage.details'),
    run: () => selectModel ? dispatchAction('selectRecord', 'models', selectModel)
      : dispatchAction('selectListRow', { selectDevice })
  }];
  const compare = row.querySelector('input[data-compare-model]');
  if (compare && compare.dataset.compareModel === selectModel) commands.push({
    node: compare, label: tr(compare.checked ? 'analysis.removeCompare' : 'analysis.addCompare'),
    run: () => dispatchAction('toggleComparison', selectModel)
  });
  for (const button of row.querySelectorAll('.row-action-popover fluent-button:not([hidden])')) {
    const command = rowCommand(button);
    if (command && command.value === selectDevice) commands.push({
      node: button, run: () => dispatchAction('handleRowAction', command)
    });
  }
  return commands;
}

export function installMacPopups(bridge) {
  return installNativeMenus(bridge, {
    rowContext,
    acceptAnchor(trigger, rect, cancelled = false) {
      return !cancelled && rect.width > 0 && rect.height > 0
        && !trigger.closest('#analysis-filter-panel[popover]:not(:popover-open)')
        && !anchorMoved(trigger, rect);
    },
    placement: (rect, selected) => ({ x: rect.left, y: selected >= 0 ? rect.top : rect.bottom + 3 })
  });
}
