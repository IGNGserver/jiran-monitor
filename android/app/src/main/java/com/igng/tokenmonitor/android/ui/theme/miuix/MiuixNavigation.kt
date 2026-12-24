@file:OptIn(
  androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class,
  androidx.compose.foundation.layout.ExperimentalLayoutApi::class
)
package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.animation.AnimatedContentTransitionScope.SlideDirection
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.core.LateralArrival
import com.igng.tokenmonitor.android.ui.core.topDestination
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.RouteTransitions
import com.igng.tokenmonitor.android.ui.theme.motionEnabled

internal object MiuixMotion : MotionScheme {
  override fun <T> defaultSpatialSpec() = spring<T>(dampingRatio = .92f, stiffness = 620f)
  override fun <T> fastSpatialSpec() = spring<T>(dampingRatio = .86f, stiffness = 980f)
  override fun <T> slowSpatialSpec() = spring<T>(dampingRatio = 1f, stiffness = 410f)
  override fun <T> defaultEffectsSpec() = tween<T>(190)
  override fun <T> fastEffectsSpec() = tween<T>(125)
  override fun <T> slowEffectsSpec() = tween<T>(260)
}

internal object StillMotion : MotionScheme {
  override fun <T> defaultSpatialSpec() = snap<T>()
  override fun <T> fastSpatialSpec() = snap<T>()
  override fun <T> slowSpatialSpec() = snap<T>()
  override fun <T> defaultEffectsSpec() = snap<T>()
  override fun <T> fastEffectsSpec() = snap<T>()
  override fun <T> slowEffectsSpec() = snap<T>()
}

// The host removes these transitions altogether for reduced motion.
internal val miuixTransitions = RouteTransitions(
  enter = { arrival, pop ->
    val fromStart = arrival == LateralArrival.FromStart || (arrival == null && pop)
    val direction = if (fromStart) SlideDirection.End else SlideDirection.Start
    slideIntoContainer(direction, MiuixMotion.defaultSpatialSpec()) { width ->
      if (arrival == null) width / 5 else width / 14
    } + fadeIn(MiuixMotion.defaultEffectsSpec())
  },
  exit = { _, _ -> fadeOut(MiuixMotion.fastEffectsSpec()) }
)

@Composable
internal fun MiuixNavigation(
  kit: MiuixComponents, route: String?, showBar: Boolean,
  select: (Destination) -> Unit, content: @Composable () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val visible = showBar && !WindowInsets.isImeVisible
  val destinations = Destinations.all
  val current = topDestination(route)
  Column(Modifier.fillMaxSize().background(colors.surface).safeDrawingPadding().imePadding()) {
    // A measured sibling keeps the last row and snackbar above the navigation bar.
    Box(Modifier.weight(1f).fillMaxWidth()) { content() }
    if (visible) BoxWithConstraints(
      Modifier.fillMaxWidth().background(colors.surfaceContainerLow).selectableGroup()
    ) {
      val minimum = maxOf(TouchMin, 26.dp * LocalDensity.current.fontScale + 6.dp)
      val scroll = maxWidth < minimum * destinations.size
      val height = if (maxHeight < 480.dp) 60.dp else 72.dp
      val track = rememberScrollState()
      LaunchedEffect(current, track.maxValue, scroll) {
        if (scroll && track.maxValue in 1 until Int.MAX_VALUE) {
          val index = destinations.indexOfFirst { it.route == current }.coerceAtLeast(0)
          track.scrollTo(track.maxValue * index / destinations.lastIndex.coerceAtLeast(1))
        }
      }
      val items: @Composable RowScope.() -> Unit = {
        destinations.forEach { item ->
          val width = if (scroll) Modifier.width(minimum) else Modifier.weight(1f)
          DestinationItem(item, route, select, expanded = false, modifier = width.heightIn(min = height))
        }
      }
      kit.NavigationSurface {
        if (scroll) Row(Modifier.horizontalScroll(track), verticalAlignment = Alignment.CenterVertically, content = items)
        else items()
      }
    }
  }
}

@Composable
internal fun MiuixRail(
  kit: MiuixComponents, route: String?, expanded: Boolean, select: (Destination) -> Unit, content: @Composable () -> Unit
) {
  Row(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface).safeDrawingPadding().imePadding()) {
    kit.RailSurface(expanded) {
      Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp).selectableGroup(),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Destinations.all.forEach { item ->
          DestinationItem(item, route, select, expanded, Modifier.fillMaxWidth().heightIn(min = if (expanded) 56.dp else 72.dp))
        }
      }
    }
    Box(Modifier.weight(1f).fillMaxHeight()) { content() }
  }
}

// 0.9.1's bar items have a fixed 64dp height and both built-in item types use
// 40% opacity for unselected text. Keep the kit surfaces and measure the label.
@Composable
private fun DestinationItem(
  item: Destination, route: String?, select: (Destination) -> Unit, expanded: Boolean, modifier: Modifier
) {
  val feedback = rememberAppHaptics()
  val colors = MaterialTheme.colorScheme
  val selected = item.route == topDestination(route)
  val ink = when {
    selected && expanded -> colors.onPrimaryContainer
    selected -> colors.primary
    else -> colors.onSurfaceVariant
  }
  val shape = MaterialTheme.shapes.medium
  val interaction = remember { MutableInteractionSource() }
  val target = modifier.clip(shape)
    .then(if (expanded && selected) Modifier.background(colors.primaryContainer) else Modifier)
    .focusOutline(interaction, shape)
    .selectable(selected, role = Role.Tab, interactionSource = interaction, onClick = {
      if (route != item.route) {
        feedback.perform(HapticEvent.Selection)
        select(item)
      }
    })
  val scale by animateFloatAsState(
    if (selected && motionEnabled()) 1.06f else 1f,
    animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(), label = "miuixDestination"
  )
  val glyph: @Composable () -> Unit = {
    Icon(painterResource(item.glyph(selected)), null, Modifier.size(25.dp).graphicsLayer {
      scaleX = scale
      scaleY = scale
    }, tint = ink)
  }
  val label: @Composable () -> Unit = {
    Text(item.label, color = ink, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
      style = if (expanded) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelSmall)
  }
  if (expanded) {
    Row(target.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(14.dp)) {
      glyph()
      label()
    }
  } else {
    Column(target.padding(vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically)) {
      glyph()
      label()
    }
  }
}

private fun Destination.glyph(selected: Boolean) = when (route) {
  "overview" -> if (selected) R.drawable.miuix_nav_home_selected else R.drawable.miuix_nav_home
  "analytics" -> if (selected) R.drawable.miuix_nav_analytics_selected else R.drawable.miuix_nav_analytics
  "status" -> if (selected) R.drawable.miuix_nav_status_selected else R.drawable.miuix_nav_status
  "devices" -> if (selected) R.drawable.miuix_nav_devices_selected else R.drawable.miuix_nav_devices
  "more" -> if (selected) R.drawable.miuix_nav_more_selected else R.drawable.miuix_nav_more
  else -> icon
}
