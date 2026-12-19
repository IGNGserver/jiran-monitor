package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.animation.AnimatedContentTransitionScope.SlideDirection
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.core.LateralArrival
import com.igng.tokenmonitor.android.ui.theme.ComponentStyle
import com.igng.tokenmonitor.android.ui.theme.RouteTransitions
import com.igng.tokenmonitor.android.ui.theme.ThemeEnvironment
import com.igng.tokenmonitor.android.ui.theme.ThemePresentation
import com.igng.tokenmonitor.android.ui.theme.appScheme

internal val materialStyle = ComponentStyle(
  id = MATERIAL_STYLE_ID,
  label = "Material 3 Expressive",
  description = "原生 Android Material 3 Expressive 视觉与动效",
  presentation = ThemePresentation(
    components = MaterialComponents(),
    transitions = {
      val scheme = MaterialTheme.motionScheme
      val effect = scheme.fastEffectsSpec<Float>()
      val move = scheme.defaultSpatialSpec<androidx.compose.ui.unit.IntOffset>()
      RouteTransitions(
        enter = { arrival, pop ->
          when {
            arrival != null -> {
              val side = if (arrival == LateralArrival.FromStart) SlideDirection.Start else SlideDirection.End
              slideIntoContainer(side, move, initialOffset = { it / 10 }) + fadeIn(effect)
            }
            pop -> fadeIn(effect)
            else -> fadeIn(effect) + slideInVertically(move) { it / 14 }
          }
        },
        exit = { _, _ -> fadeOut(effect) }
      )
    },
    environment = { context, seed, dark ->
      val scheme = appScheme(context, seed, dark)
      ThemeEnvironment(scheme) { enabled, content ->
        MaterialExpressiveTheme(
          colorScheme = scheme,
          motionScheme = if (enabled) MotionScheme.expressive() else MotionScheme.standard(),
          content = content
        )
      }
    }
  )
)
