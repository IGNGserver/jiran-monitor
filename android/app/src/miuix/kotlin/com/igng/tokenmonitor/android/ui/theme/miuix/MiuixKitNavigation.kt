package com.igng.tokenmonitor.android.ui.theme.miuix

import android.view.accessibility.AccessibilityManager
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.core.topDestination
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.LocalFloatingNavigationInset
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import top.yukonga.miuix.kmp.basic.NavigationRail
import top.yukonga.miuix.kmp.blur.layerBackdrop
import top.yukonga.miuix.kmp.blur.rememberLayerBackdrop
import top.yukonga.miuix.kmp.glass.GlassNavigationBar
import top.yukonga.miuix.kmp.glass.GlassNavigationBarDefaults
import top.yukonga.miuix.kmp.glass.GlassNavigationItem
import top.yukonga.miuix.kmp.glass.GlassNavigationRail
import top.yukonga.miuix.kmp.glass.GlassNavigationRailDefaults
import top.yukonga.miuix.kmp.material.isRuntimeShaderSupported
import top.yukonga.miuix.kmp.theme.MiuixTheme

@Composable
private fun NavigationPanel(
  route: String?, select: (Destination) -> Unit,
  panel: @Composable (List<GlassNavigationItem>, Int, (Int) -> Unit) -> Unit
) {
  val destinations = Destinations.all
  val current = topDestination(route)
  val feedback = rememberAppHaptics()
  val items = destinations.map { item ->
    GlassNavigationItem(ImageVector.vectorResource(item.glyph(item.route == current)), label = item.localizedLabel())
  }
  panel(items, destinations.indexOfFirst { it.route == current }) { index ->
    val item = destinations[index]
    if (item.route != route) {
      feedback.perform(HapticEvent.Selection)
      select(item)
    }
  }
}

@Composable
private fun reserveFocusSpace(): Boolean {
  val manager = LocalContext.current.getSystemService(AccessibilityManager::class.java)
  var exploring by remember(manager) { mutableStateOf(manager?.isTouchExplorationEnabled == true) }
  DisposableEffect(manager) {
    val listener = AccessibilityManager.TouchExplorationStateChangeListener { exploring = it }
    manager?.addTouchExplorationStateChangeListener(listener)
    onDispose { manager?.removeTouchExplorationStateChangeListener(listener) }
  }
  return exploring || LocalInputModeManager.current.inputMode == InputMode.Keyboard
}

private enum class BarLayout { Floating, Short, Docked }

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MiuixCompactFrame(
  kit: MiuixComponents, route: String?, showBar: Boolean, select: (Destination) -> Unit,
  content: @Composable () -> Unit
) {
  val density = LocalDensity.current
  val margin = 16.dp
  val minimum = TouchMin * Destinations.all.size + (margin + GlassNavigationBarDefaults.ContentPaddingHorizontal) * 2
  val background = MiuixTheme.colorScheme.background
  // AdaptiveNavigation moves a live destination between themes. Keep it in the main
  // composition, since subcomposing it during measurement loses the previous state.
  var layout by remember { mutableStateOf(BarLayout.Floating) }
  val safe = WindowInsets.systemBars.union(WindowInsets.displayCutout)
  // Measure before IME padding so typing never changes the navigation layout.
  Box(Modifier.fillMaxSize().background(background).windowInsetsPadding(safe)
    .onSizeChanged { size ->
      layout = with(density) {
        when {
          size.width < minimum.roundToPx() || size.height < 360.dp.roundToPx() -> BarLayout.Docked
          size.height < 480.dp.roundToPx() -> BarLayout.Short
          else -> BarLayout.Floating
        }
      }
    }.imePadding()) {
    // The glass bar caps caption size and cannot scroll. Keep a measured sibling in these layouts.
    if (!motionEnabled() || density.fontScale > 1.25f || layout == BarLayout.Docked) {
      MiuixNavigation(kit, route, showBar, select, content)
      return@Box
    }

    val visible = showBar && !WindowInsets.isImeVisible
    val gap = if (layout == BarLayout.Short) 4.dp else 10.dp
    var barHeight by remember(density, gap) { mutableStateOf(GlassNavigationBarDefaults.Height + gap * 2) }
    // Focus scrolling stops at the viewport edge. Move that edge above the bar for
    // keyboard and screen-reader navigation, without replacing the live page.
    val reserveSpace = visible && reserveFocusSpace()
    val backdrop = if (visible && !reserveSpace && isRuntimeShaderSupported() && LocalView.current.isHardwareAccelerated) {
      rememberLayerBackdrop(backgroundColor = background)
    } else null

    // Record the opaque page once. Keep the glass out of its own sampling layer.
    val layer = if (backdrop != null) Modifier.layerBackdrop(backdrop) else Modifier
    Box(Modifier.fillMaxSize().then(layer).background(background).padding(bottom = if (reserveSpace) barHeight else 0.dp)) {
      CompositionLocalProvider(LocalFloatingNavigationInset provides if (visible && !reserveSpace) barHeight else 0.dp) {
        content()
      }
    }
    if (visible) {
      NavigationPanel(route, select) { items, index, onSelect ->
        GlassNavigationBar(
          items = items, selectedIndex = index, onSelect = onSelect, backdrop = backdrop,
          modifier = Modifier.align(Alignment.BottomCenter).widthIn(max = 480.dp)
            .onSizeChanged { barHeight = with(density) { it.height.toDp() } }
            .padding(horizontal = margin, vertical = gap),
          selectedColor = MiuixTheme.colorScheme.primary, defaultWindowInsetsPadding = false
        )
      }
    }
  }
}

@Composable
internal fun MiuixSideBar(
  route: String?, select: (Destination) -> Unit, expanded: Boolean, fallback: @Composable ColumnScope.() -> Unit
) {
  // Collapsed GlassNavigationRail is a horizontal title strip. Our compact rail stays vertical.
  if (!expanded || !motionEnabled() || LocalDensity.current.fontScale > 1.25f) {
    NavigationRail(
      color = MiuixTheme.colorScheme.surfaceContainer, showDivider = false,
      defaultWindowInsetsPadding = false, minWidth = if (expanded) 240.dp else 88.dp, content = fallback
    )
  } else {
    val width = GlassNavigationRailDefaults.ExpandedWidth + GlassNavigationRailDefaults.Margin * 2
    NavigationPanel(route, select) { items, index, onSelect ->
      GlassNavigationRail(
        items = items, selectedIndex = index, onSelect = onSelect, backdrop = null, modifier = Modifier.width(width),
        selectedColor = MiuixTheme.colorScheme.primary, showToggle = false, defaultWindowInsetsPadding = false
      )
    }
  }
}
