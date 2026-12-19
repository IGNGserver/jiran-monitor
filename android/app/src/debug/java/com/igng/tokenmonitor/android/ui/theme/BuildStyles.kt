package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.theme.m3e.materialStyle

internal val buildStyles = listOf(
  ComponentStyle("debug-chips", "调试 · 标签与列表", materialStyle.presentation.copy(components = ChipComponents))
)

private object ChipComponents : MaterialComponents() {
  @Composable
  override fun OptionGroup(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit,
    modifier: Modifier, scrollable: Boolean
  ) {
    FlowRow(
      modifier.fillMaxWidth().selectableGroup().testTag("debug-chips")
        .then(if (scrollable) Modifier.horizontalScroll(rememberScrollState()) else Modifier),
      horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      options.forEachIndexed { index, text ->
        FilterChip(
          selected = index == selectedIndex,
          onClick = { if (index != selectedIndex) onSelect(index) },
          label = { Text(text) },
          modifier = Modifier.heightIn(min = TouchMin).semantics { role = Role.RadioButton }
        )
      }
    }
  }

  @Composable
  override fun RadioRow(
    selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier,
    description: String?, leading: @Composable (() -> Unit)?
  ) {
    ListItem(
      modifier = modifier.selectable(selected, role = Role.RadioButton, onClick = onSelect),
      leadingContent = { RadioButton(selected, null) },
      supportingContent = description?.let { { Text(it) } },
      trailingContent = leading
    ) { Text(label) }
  }
}
