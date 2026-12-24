package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.animation.AnimatedContentTransitionScope.SlideDirection
import androidx.compose.animation.core.snap
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Typography
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID
import com.igng.tokenmonitor.android.ui.core.LateralArrival
import com.igng.tokenmonitor.android.ui.theme.ComponentStyle
import com.igng.tokenmonitor.android.ui.theme.RouteTransitions
import com.igng.tokenmonitor.android.ui.theme.ThemeEnvironment
import com.igng.tokenmonitor.android.ui.theme.ThemePresentation
import com.igng.tokenmonitor.android.ui.theme.appScheme

// Retain Android's font fallback, scalable type and line heights. The smallest labels
// here include costs and reset dates, so give them the 12/16 role used for captions.
private val readingType by lazy {
  val base = Typography()
  with(base) {
    copy(
      labelSmall = labelMedium,
      labelSmallEmphasized = labelMediumEmphasized,
      titleMedium = titleMedium.copy(fontFeatureSettings = "tnum"),
      titleMediumEmphasized = titleMediumEmphasized.copy(
        fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"
      ),
      displayLargeEmphasized = displayLargeEmphasized.copy(fontFeatureSettings = "tnum"),
      displayMediumEmphasized = displayMediumEmphasized.copy(fontFeatureSettings = "tnum"),
      headlineMediumEmphasized = headlineMediumEmphasized.copy(fontFeatureSettings = "tnum")
    )
  }
}

// The host already suppresses route transitions. Also stop scheme-driven motion
// inside the Material controls when the user opts out only in Jiran.
internal object ReducedMotionScheme : MotionScheme {
  override fun <T> defaultSpatialSpec() = snap<T>()
  override fun <T> fastSpatialSpec() = snap<T>()
  override fun <T> slowSpatialSpec() = snap<T>()
  override fun <T> defaultEffectsSpec() = snap<T>()
  override fun <T> fastEffectsSpec() = snap<T>()
  override fun <T> slowEffectsSpec() = snap<T>()
}

internal val materialStyle = ComponentStyle(
  id = MATERIAL_STYLE_ID,
  label = "Material 3 Expressive",
  description = "原生 Android Material 3 Expressive 视觉与动效",
  presentation = ThemePresentation(
    components = ExpressiveComponents,
    compactNavigation = { route, showBar, select, content ->
      ExpressiveNavigation(route, showBar, select, content)
    },
    navigationIcon = { item, selected -> ExpressiveNavigationIcon(item, selected) },
    devices = { page -> DeviceUsage(page) },
    dailyTrend = { days, metric, modifier -> DailyTrend(days, metric, modifier) },
    transitions = {
      val scheme = MaterialTheme.motionScheme
      val travel = with(LocalDensity.current) { 32.dp.roundToPx() }
      remember(scheme, travel) {
        val effect = scheme.fastEffectsSpec<Float>()
        val move = scheme.fastSpatialSpec<IntOffset>()
        RouteTransitions(
          enter = { arrival, pop ->
            when {
              arrival != null -> {
                // SlideDirection points from the entering edge toward the destination.
                val direction = if (arrival == LateralArrival.FromStart) SlideDirection.End else SlideDirection.Start
                slideIntoContainer(direction, move) { (it / 10).coerceIn(-travel, travel) } + fadeIn(effect)
              }
              pop -> fadeIn(effect)
              else -> fadeIn(effect) + slideInVertically(move) { minOf(it / 14, travel) }
            }
          },
          exit = { tabSwitch, pop ->
            if (pop && !tabSwitch) fadeOut(effect) + slideOutVertically(move) { minOf(it / 14, travel) }
            else fadeOut(effect)
          }
        )
      }
    },
    environment = { context, seed, dark ->
      val scheme = appScheme(context, seed, dark)
      ThemeEnvironment(scheme) { enabled, content ->
        MaterialExpressiveTheme(
          colorScheme = scheme,
          typography = readingType,
          motionScheme = if (enabled) MotionScheme.expressive() else ReducedMotionScheme,
          content = content
        )
      }
    }
  )
)
