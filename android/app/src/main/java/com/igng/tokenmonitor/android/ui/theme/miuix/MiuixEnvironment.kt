@file:OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)
package com.igng.tokenmonitor.android.ui.theme.miuix

import android.content.Context
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import com.igng.tokenmonitor.android.ui.theme.ThemeEnvironment
import com.igng.tokenmonitor.android.ui.theme.appScheme

/** Preserve seed pairs and wallpaper roles. Cards sit on neutral grouped surfaces in both modes. */
internal fun miuixScheme(base: ColorScheme, dark: Boolean): ColorScheme {
  val canvas = if (dark) Color(0xFF000000) else Color(0xFFF5F5F5)
  val card = if (dark) Color(0xFF191919) else Color(0xFFFFFFFF)
  val text = if (dark) Color(0xFFF3F3F3) else Color(0xFF151515)
  val track = if (dark) Color(0xFF333335) else Color(0xFFE8E8EA)
  return base.copy(
    background = canvas, onBackground = text,
    surface = canvas, onSurface = text,
    surfaceVariant = track,
    onSurfaceVariant = if (dark) Color(0xFFBBBBBF) else Color(0xFF5B5B62),
    surfaceDim = if (dark) canvas else Color(0xFFE1E1E3),
    surfaceBright = if (dark) Color(0xFF373739) else card,
    surfaceContainerLowest = if (dark) Color(0xFF101010) else card,
    surfaceContainerLow = card,
    surfaceContainer = if (dark) Color(0xFF202022) else Color(0xFFF1F1F3),
    surfaceContainerHigh = if (dark) Color(0xFF29292B) else Color(0xFFEDEDEF),
    surfaceContainerHighest = track,
    outline = if (dark) Color(0xFF95959A) else Color(0xFF76767B),
    outlineVariant = if (dark) Color(0xFF39393C) else Color(0xFFDEDEE1)
  )
}

internal fun miuixEnvironment(context: Context, seed: ThemeSeedId, dark: Boolean, kit: MiuixComponents): ThemeEnvironment {
  val scheme = miuixScheme(appScheme(context, seed, dark), dark)
  return ThemeEnvironment(scheme) { enabled, content ->
    MaterialTheme(
      colorScheme = scheme, shapes = shapes, typography = typography,
      motionScheme = if (enabled) MiuixMotion else StillMotion
    ) {
      kit.Provide(scheme, dark, enabled, content)
    }
  }
}

private val shapes = Shapes(
  extraSmall = RoundedCornerShape(8.dp), small = RoundedCornerShape(12.dp),
  medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(20.dp),
  extraLarge = RoundedCornerShape(28.dp)
)

// Use the device sans family (including the user's chosen CJK face). Keep sp scaling and
// sufficient leading for multi-line fallback glyphs. Numeric columns use tabular figures.
private fun type(size: Int, height: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(
  fontFamily = FontFamily.SansSerif, fontSize = size.sp, lineHeight = height.sp,
  fontWeight = weight, letterSpacing = 0.sp, fontFeatureSettings = "tnum"
)

private val typography = Typography(
  displayLarge = type(44, 54, FontWeight.Medium),
  displayMedium = type(36, 46, FontWeight.Medium),
  displaySmall = type(32, 42, FontWeight.Medium),
  headlineLarge = type(32, 42, FontWeight.Medium),
  headlineMedium = type(26, 36, FontWeight.Medium),
  headlineSmall = type(22, 30, FontWeight.Medium),
  titleLarge = type(20, 28, FontWeight.Medium),
  titleMedium = type(17, 25, FontWeight.Medium),
  titleSmall = type(15, 22, FontWeight.Medium),
  bodyLarge = type(17, 25), bodyMedium = type(15, 22), bodySmall = type(13, 20),
  labelLarge = type(15, 22, FontWeight.Medium), labelMedium = type(13, 20), labelSmall = type(12, 18),
  displayLargeEmphasized = type(44, 54, FontWeight.SemiBold),
  displayMediumEmphasized = type(36, 46, FontWeight.SemiBold),
  displaySmallEmphasized = type(32, 42, FontWeight.SemiBold),
  headlineLargeEmphasized = type(32, 42, FontWeight.Medium),
  headlineMediumEmphasized = type(26, 36, FontWeight.SemiBold),
  headlineSmallEmphasized = type(22, 30, FontWeight.SemiBold),
  titleLargeEmphasized = type(20, 28, FontWeight.SemiBold),
  titleMediumEmphasized = type(17, 25, FontWeight.SemiBold),
  titleSmallEmphasized = type(15, 22, FontWeight.SemiBold),
  bodyLargeEmphasized = type(17, 25, FontWeight.Medium),
  bodyMediumEmphasized = type(15, 22, FontWeight.Medium),
  bodySmallEmphasized = type(13, 20, FontWeight.Medium),
  labelLargeEmphasized = type(15, 22, FontWeight.SemiBold),
  labelMediumEmphasized = type(13, 20, FontWeight.Medium),
  labelSmallEmphasized = type(12, 18, FontWeight.Medium)
)
