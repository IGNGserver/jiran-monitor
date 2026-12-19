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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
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
  val feedback = rememberAppHaptics()
  val destinations = Destinations.all
  val current = topDestination(route)
  Column(Modifier.fillMaxSize().background(colors.surface).safeDrawingPadding().imePadding()) {
    // A measured sibling keeps the last row and snackbar above the navigation bar.
    Box(Modifier.weight(1f).fillMaxWidth()) { content() }
    if (visible) BoxWithConstraints(
      Modifier.fillMaxWidth().background(colors.surfaceContainerLow).selectableGroup()
    ) {
      val scroll = maxWidth < TouchMin * destinations.size
      val track = rememberScrollState()
      LaunchedEffect(current, track.maxValue, scroll) {
        if (scroll && track.maxValue in 1 until Int.MAX_VALUE) {
          val index = destinations.indexOfFirst { it.route == current }.coerceAtLeast(0)
          track.scrollTo(track.maxValue * index / destinations.lastIndex.coerceAtLeast(1))
        }
      }
      val items: @Composable RowScope.() -> Unit = {
        destinations.forEach { item ->
          val selected = item.route == current
          val ink = if (selected) colors.primary else colors.onSurfaceVariant
          val interaction = remember { MutableInteractionSource() }
          val scale by animateFloatAsState(
            if (selected && motionEnabled()) 1.08f else 1f,
            animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(), label = "miuixDestination"
          )
          val shape = MaterialTheme.shapes.medium
          Column(
            (if (scroll) Modifier.width(TouchMin) else Modifier.weight(1f))
              .heightIn(min = TouchMin).clip(shape).focusOutline(interaction, shape)
              .selectable(selected, role = Role.Tab, interactionSource = interaction, onClick = {
                if (route != item.route) {
                  feedback.perform(HapticEvent.Selection)
                  select(item)
                }
              })
              .padding(vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally
          ) {
            Icon(painterResource(item.icon), null, Modifier.size(23.dp).graphicsLayer {
              scaleX = scale
              scaleY = scale
            }, tint = ink)
            Text(item.label, style = MaterialTheme.typography.labelSmall, color = ink,
              fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
            Spacer(Modifier.width(14.dp).height(3.dp)
              .background(if (selected) ink else androidx.compose.ui.graphics.Color.Transparent, CircleShape))
          }
        }
      }
      if (scroll) Row(Modifier.horizontalScroll(track), verticalAlignment = Alignment.CenterVertically, content = items)
      else kit.NavigationSurface(items)
    }
  }
}
