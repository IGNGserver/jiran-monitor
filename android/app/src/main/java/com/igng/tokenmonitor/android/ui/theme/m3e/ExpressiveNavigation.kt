@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.annotation.DrawableRes
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.core.topDestination
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.motionEnabled

/** Leave the destination in the main composition when swapping the bar for a wide rail. */
@Composable
internal fun ExpressiveNavigation(
  route: String?, showBar: Boolean, select: (Destination) -> Unit, content: @Composable () -> Unit
) {
  val visible = showBar && !WindowInsets.isImeVisible
  val safe = WindowInsets.safeDrawing
  // The measured bar owns the bottom inset. On details and while typing the page takes it back.
  val reserved = if (visible) Modifier.consumeWindowInsets(safe.only(WindowInsetsSides.Bottom)) else Modifier
  Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
    Box(Modifier.weight(1f).fillMaxWidth().then(reserved).windowInsetsPadding(safe)) { content() }
    if (visible) ExpressiveBar(route, select)
  }
}

@Composable
private fun ExpressiveBar(route: String?, select: (Destination) -> Unit) {
  val items = Destinations.all
  val active = topDestination(route)
  val label = MaterialTheme.typography.labelMedium
  val widths = labelWidths(items.map { it.localizedLabel() }, label)
  val haptics = rememberAppHaptics()
  val choose: (Destination) -> Unit = { item ->
    if (item.route != route) {
      haptics.perform(HapticEvent.Selection)
      select(item)
    }
  }
  BoxWithConstraints(
    Modifier.fillMaxWidth().background(NavigationBarDefaults.containerColor)
      .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom))
  ) {
    val dock = with(LocalDensity.current) {
      DockLayout(constraints.maxWidth, widths, TouchMin.roundToPx(), Space.s.roundToPx(), maxHeight < 480.dp)
    }
    if (dock.short) {
      val strip = if (dock.scroll) scrollableStrip(active, dock.stripWidth) else Modifier
      ShortNavigationBar(modifier = strip, windowInsets = WindowInsets(0)) {
        items.forEach { item ->
          val selected = item.route == active
          ShortNavigationBarItem(
            selected = selected, onClick = { choose(item) },
            icon = { ExpressiveNavigationIcon(item, selected) },
            label = { Text(item.localizedLabel(), Modifier.fillMaxWidth(), style = label, textAlign = TextAlign.Center) }
          )
        }
      }
    } else {
      NavigationBar(windowInsets = WindowInsets(0)) {
        items.forEach { item ->
          val selected = item.route == active
          NavigationBarItem(
            selected = selected, onClick = { choose(item) },
            icon = { ExpressiveNavigationIcon(item, selected) },
            label = { Text(item.localizedLabel(), Modifier.fillMaxWidth(), style = label, textAlign = TextAlign.Center) }
          )
        }
      }
    }
  }
}

/** Only narrow multi-window layouts and very large labels need horizontal scrolling. */
@Composable
private fun scrollableStrip(active: String, width: Int): Modifier {
  val track = rememberScrollState()
  val widths = List(Destinations.all.size) { width / Destinations.all.size }
  LaunchedEffect(active, track.viewportSize, widths) {
    val target = ChoiceStrip.scrollTarget(widths, Destinations.routes.indexOf(active), 0, track.viewportSize, track.value)
    if (target != null) track.scrollTo(target)
  }
  // Keep the minimum unconstrained. ShortNavigationBar passes it through to each item.
  return Modifier.horizontalScroll(track).widthIn(max = with(LocalDensity.current) { width.toDp() })
}

@DrawableRes
internal fun selectedNavigationIcon(item: Destination): Int = when (item.icon) {
  Symbols.Home -> R.drawable.m3e_home_filled
  Symbols.Poll -> R.drawable.m3e_analytics_filled
  Symbols.Wallet -> R.drawable.account_wallet_selected
  Symbols.PhoneLaptop -> R.drawable.m3e_devices_filled
  // The standard and filled tune outlines are identical, so use the heavier Rounded glyph.
  Symbols.Apps -> R.drawable.m3e_tune_selected
  else -> item.icon
}

@Composable
internal fun ExpressiveNavigationIcon(item: Destination, selected: Boolean) {
  val glyph: @Composable (Boolean) -> Unit = { filled ->
    Icon(painterResource(if (filled) selectedNavigationIcon(item) else item.icon), null)
  }
  if (!motionEnabled()) return glyph(selected)
  val motion = MaterialTheme.motionScheme
  val position by animateFloatAsState(
    if (selected) 1f else 0f, motion.fastSpatialSpec(), label = "navigationIconScale"
  )
  Crossfade(
    targetState = selected,
    modifier = Modifier.size(24.dp).graphicsLayer {
      // One small pulse during selection, with a fixed icon slot and no label movement.
      val t = position.coerceIn(0f, 1f)
      scaleX = if (selected) 1f + .28f * t * (1f - t) else 1f
      scaleY = scaleX
    },
    animationSpec = motion.fastEffectsSpec(), label = "navigationIconFill", content = glyph
  )
}
