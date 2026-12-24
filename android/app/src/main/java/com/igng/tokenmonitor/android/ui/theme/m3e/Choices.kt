@file:OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)

package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.motionEnabled

// The CJK period names, currency codes and mixed model labels have very different advances.
// A character count also misses Android's nonlinear font scaling.
@Composable
internal fun labelWidths(options: List<String>, style: TextStyle): List<Int> {
  val measurer = rememberTextMeasurer()
  return remember(options, style, measurer) {
    options.map { measurer.measure(it, style = style, softWrap = false).size.width }
  }
}

@Composable
internal fun ConnectedChoices(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit,
  modifier: Modifier, scrollable: Boolean
) {
  if (options.isEmpty()) return
  val style = MaterialTheme.typography.labelLarge
  val labels = labelWidths(options, style)
  val density = LocalDensity.current
  val track = rememberScrollState()
  val motion = motionEnabled()
  val move = MaterialTheme.motionScheme.fastSpatialSpec<Float>()
  val effects = MaterialTheme.motionScheme
  BoxWithConstraints(modifier.fillMaxWidth()) {
    val gap = with(density) { Space.xxs.roundToPx() }
    val cell = (constraints.maxWidth - gap * options.lastIndex) / options.size
    val inset = with(density) { Space.s.roundToPx() }
    val minimum = with(density) { TouchMin.roundToPx() }
    val mark = with(density) { 16.dp.roundToPx() + Space.xs.roundToPx() }
    val maxLabel = labels.max()
    val scroll = scrollable || cell < maxOf(minimum, maxLabel + 2 * inset)
    val showCheck = scroll || cell >= maxLabel + 2 * inset + mark
    // Reserve the checkmark across choices. Selecting a different option must not resize
    // the strip or move the neighbouring target under the user's finger.
    val widths = remember(labels, mark, minimum, inset) {
      labels.map { maxOf(minimum, it + mark + 3 * inset) }
    }
    val viewport = track.viewportSize
    LaunchedEffect(scroll, selectedIndex, widths, gap, viewport, motion) {
      if (!scroll) return@LaunchedEffect
      val target = ChoiceStrip.scrollTarget(widths, selectedIndex, gap, viewport, track.value)
        ?: return@LaunchedEffect
      if (motion) track.animateScrollTo(target, move) else track.scrollTo(target)
    }
    Row(
      Modifier.selectableGroup().then(if (scroll) Modifier.horizontalScroll(track) else Modifier.fillMaxWidth()),
      horizontalArrangement = Arrangement.spacedBy(Space.xxs)
    ) {
      options.forEachIndexed { index, label ->
        val checked = index == selectedIndex
        val slot = if (scroll) Modifier.width(with(density) { widths[index].toDp() }) else Modifier.weight(1f)
        ToggleButton(
          checked = checked, onCheckedChange = { if (!checked) onSelect(index) },
          modifier = slot.heightIn(min = TouchMin).semantics { role = Role.RadioButton; selected = checked },
          shapes = when {
            options.size == 1 -> ToggleButtonDefaults.shapesFor(ToggleButtonDefaults.size)
            index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
            index == options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
            else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
          },
          contentPadding = PaddingValues(Space.s)
        ) {
          if (showCheck) {
            AnimatedVisibility(
              visible = checked,
              enter = expandHorizontally(effects.fastEffectsSpec(), Alignment.Start) + fadeIn(effects.fastEffectsSpec()),
              exit = shrinkHorizontally(effects.fastEffectsSpec(), Alignment.Start) + fadeOut(effects.fastEffectsSpec())
            ) {
              Icon(painterResource(Symbols.Checkmark), null, Modifier.padding(end = Space.xs).size(16.dp))
            }
          }
          Text(label, style = style)
        }
      }
    }
  }
}

@Composable
internal fun ReadingTabs(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier
) {
  if (options.isEmpty()) return
  val style = MaterialTheme.typography.titleSmall
  val labels = labelWidths(options, style)
  BoxWithConstraints(modifier.fillMaxWidth()) {
    val scroll = with(LocalDensity.current) {
      constraints.maxWidth / options.size < maxOf(TouchMin.roundToPx(), labels.max() + 2 * Space.s.roundToPx())
    }
    val tabs: @Composable () -> Unit = {
      options.forEachIndexed { index, label ->
        Tab(
          selected = index == selectedIndex, onClick = { if (index != selectedIndex) onSelect(index) },
          modifier = Modifier.heightIn(min = TouchMin)
        ) {
          Text(label, style = style, modifier = Modifier.padding(horizontal = Space.s, vertical = Space.m))
        }
      }
    }
    if (scroll) PrimaryScrollableTabRow(selectedTabIndex = selectedIndex, edgePadding = 0.dp, tabs = tabs)
    else PrimaryTabRow(selectedTabIndex = selectedIndex, tabs = tabs)
  }
}
