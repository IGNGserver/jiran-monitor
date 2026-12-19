package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.focusOutline

/** Size for the selected weight so moving the cursor never shifts neighbouring labels. */
@Composable
internal fun MiuixOptions(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier,
  scrollable: Boolean, tabs: Boolean, underline: Boolean
) {
  if (options.isEmpty()) return
  val colors = MaterialTheme.colorScheme
  val label = MaterialTheme.typography.titleSmall
  val measure = rememberTextMeasurer()
  val density = LocalDensity.current
  val widths = remember(options, measure, label, density) {
    with(density) {
      options.map { text ->
        val size = measure.measure(text, label.copy(fontWeight = FontWeight.SemiBold), softWrap = false).size
        maxOf(TouchMin, size.width.toDp() + 24.dp)
      }
    }
  }
  val shape = MaterialTheme.shapes.medium
  val background = if (underline) Color.Transparent else colors.surfaceContainerHighest
  BoxWithConstraints(modifier.fillMaxWidth().clip(shape).background(background).padding(3.dp)) {
    // On a wide pane give all segments a share of the track, even for a normally
    // scrollable group. A single long translation can still force natural widths.
    val natural = !constraints.hasBoundedWidth || scrollable || widths.max() * options.size > maxWidth
    val remaining = if (constraints.hasBoundedWidth) maxWidth - widths.fold(0.dp) { sum, width -> sum + width }
      else 0.dp
    val scroll = natural && remaining < 0.dp
    val track = rememberScrollState()
    val window = maxWidth
    LaunchedEffect(scroll, selectedIndex, window, widths, track.maxValue) {
      if (scroll && selectedIndex in widths.indices && track.maxValue in 1 until Int.MAX_VALUE) {
        with(density) {
          val start = (0 until selectedIndex).sumOf { widths[it].roundToPx() }
          val offset = start + (widths[selectedIndex] - window).roundToPx() / 2
          track.scrollTo(offset.coerceIn(0, track.maxValue))
        }
      }
    }
    Row(Modifier.selectableGroup().then(if (scroll) Modifier.horizontalScroll(track) else Modifier.fillMaxWidth())) {
      options.forEachIndexed { index, text ->
        val selected = index == selectedIndex
        val interaction = remember { MutableInteractionSource() }
        val pill = MaterialTheme.shapes.small
        val fill = if (selected && !underline) colors.surfaceContainerLow else Color.Transparent
        Box(
          (when {
            scroll -> Modifier.width(widths[index])
            natural -> Modifier.width(widths[index] + remaining / options.size)
            else -> Modifier.weight(1f)
          })
            .heightIn(min = TouchMin).clip(pill).background(fill).focusOutline(interaction, pill)
            .selectable(selected, interactionSource = interaction, role = if (tabs) Role.Tab else Role.RadioButton,
              onClick = { if (!selected) onSelect(index) }),
          contentAlignment = Alignment.Center
        ) {
          Text(text, Modifier.padding(vertical = 10.dp), style = label,
            color = if (selected) colors.primary else colors.onSurfaceVariant,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
          if (selected && underline) Spacer(Modifier.align(Alignment.BottomCenter).width(20.dp).height(3.dp)
            .background(colors.primary, CircleShape))
        }
      }
    }
  }
}
