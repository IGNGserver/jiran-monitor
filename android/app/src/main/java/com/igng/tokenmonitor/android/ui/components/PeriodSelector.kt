package com.igng.tokenmonitor.android.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.haptics.*

@Composable
fun PeriodSelector(
  period: AnalyticsPeriodKind, ranges: Boolean, onSelect: (AnalyticsPeriodKind) -> Unit,
  modifier: Modifier = Modifier
) {
  val feedback = rememberAppHaptics()
  var open by rememberSaveable { mutableStateOf(false) }
  val choices = listOf("今日", "昨日", "本周", "本月", "全部", "自定义")
  val quick = if (ranges) listOf(0, 2, 3) else listOf(0, 3, 4)
  fun select(index: Int) {
    open = false
    feedback.perform(HapticEvent.Selection)
    onSelect(AnalyticsPeriodKind.entries[index])
  }
  Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    OptionGroup(quick.map { choices[it] }, quick.indexOf(period.ordinal),
      { select(quick[it]) }, Modifier.weight(1f))
    if (ranges) Box {
      FilledTonalIconButton({ open = true }) {
        Icon(painterResource(Symbols.Calendar), "更多时间范围 · " + choices[period.ordinal])
      }
      DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
        choices.forEachIndexed { index, text ->
          DropdownMenuItem(
            text = { Text(text) },
            trailingIcon = if (period.ordinal == index) { { Icon(painterResource(Symbols.Checkmark), null) } } else null,
            onClick = { select(index) }
          )
        }
      }
    }
  }
}
