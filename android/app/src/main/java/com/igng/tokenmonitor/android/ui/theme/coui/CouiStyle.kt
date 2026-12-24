package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.MotionScheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.ui.theme.ComponentStyle
import com.igng.tokenmonitor.android.ui.theme.RouteTransitions
import com.igng.tokenmonitor.android.ui.theme.ThemeEnvironment
import com.igng.tokenmonitor.android.ui.theme.ThemePresentation

/**
 * OPPO describes responsive light, continuous motion and elastic touch feedback in
 * https://www.oppo.com/en/newsroom/stories/oppo-color-os-17-smooth/ and
 * https://www.oppo.com/en/events/oppo-coloros17/
 * Floating navigation appears at https://www.coloros.com/version/coloros17/
 *
 * Grouping and bar placement are inferred from the device UI. Concrete geometry and interaction
 * come from https://github.com/ItosEO/COUI-Kit (third party) or our compatibility controls. Comparison rows,
 * chart scales, density breakpoints and contrast adjustments are Jiran design decisions.
 */
internal val couiStyle = ComponentStyle(
  id = COUI_STYLE_ID,
  label = "ColorOS 17 · COUI",
  description = "OPPO ColorOS 17 凝光视效、超椭圆卡片与悬浮胶囊底栏",
  presentation = ThemePresentation(
    components = CouiComponents,
    devices = { page -> CouiDevices(page) },
    dailyTrend = { days, metric, modifier -> CouiDailyTrend(days, metric, modifier) },
    transitions = {
      val ease = remember { CubicBezierEasing(0.2f, 0f, 0f, 1f) }
      RouteTransitions(
        enter = { arrival, pop ->
          when {
            arrival != null -> fadeIn(tween(180))
            pop -> slideInHorizontally(tween(320, easing = ease)) { -it / 4 } +
              fadeIn(tween(240, easing = ease), initialAlpha = 0.85f)
            else -> slideInHorizontally(tween(340, easing = ease)) { it }
          }
        },
        exit = { tabSwitch, pop ->
          when {
            tabSwitch -> fadeOut(tween(140))
            pop -> slideOutHorizontally(tween(320, easing = ease)) { it }
            else -> slideOutHorizontally(tween(340, easing = ease)) { -it / 4 } +
              fadeOut(tween(260, easing = ease), targetAlpha = 0.85f)
          }
        }
      )
    },
    snackbar = { host ->
      val colors = currentCouiColors()
      val clearance = LocalCouiBottomClearance.current
      val inset = if (clearance <= 0.dp) Modifier.navigationBarsPadding() else Modifier
      SnackbarHost(host, inset.padding(start = 16.dp, end = 16.dp, bottom = clearance + 12.dp)) { data ->
        Snackbar(
          snackbarData = data,
          shape = CouiShapes.Card,
          containerColor = if (colors.isDark) Color(0xFF2C2C2E) else Color(0xFF242426),
          contentColor = Color.White,
          actionColor = if (colors.isDark) colors.primaryText else MaterialTheme.colorScheme.inversePrimary,
          dismissActionContentColor = Color.White.copy(alpha = 0.72f)
        )
      }
    },
    compactNavigation = { route, showBar, select, content ->
      CouiFloatingNavigationScaffold(route, showBar, select, content)
    },
    navigationIcon = { item, _ -> Icon(painterResource(couiNavigationIcon(item)), null) },
    environment = { context, seed, dark ->
      val colors = couiColorsForSeed(context, seed, dark)
      val scheme = colors.toMaterialColorScheme()
      ThemeEnvironment(scheme) { enabled, content ->
        CompositionLocalProvider(LocalCouiColors provides colors, LocalIsCouiStyle provides true) {
          MaterialExpressiveTheme(
            colorScheme = scheme,
            motionScheme = if (enabled) MotionScheme.expressive() else MotionScheme.standard(),
            typography = remember { couiTypography() }
          ) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
              CouiKitThemeProvider(colors) { content() }
            } else {
              content()
            }
          }
        }
      }
    }
  )
)
