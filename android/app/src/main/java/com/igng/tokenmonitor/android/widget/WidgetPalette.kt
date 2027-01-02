package com.igng.tokenmonitor.android.widget

import android.content.Context
import android.content.res.Configuration
import androidx.compose.ui.graphics.toArgb
import com.igng.tokenmonitor.android.data.local.ThemeMode
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.ui.mochi.WidgetStatusColors
import com.igng.tokenmonitor.android.ui.mochi.mochiPalette

data class WidgetPalette(
  val isDark: Boolean,
  val surfaceTop: Int,
  val hairline: Int,
  val fg1: Int,
  val fg2: Int,
  val fg3: Int,
  val fg4: Int,
  val brand: Int,
  val brandFill: Int,
  val onBrandFill: Int,
  val brandTint: Int,
  val brandTintFg: Int,
  val track: Int,
  val trackInner: Int,
  val success: Int,
  val successBg: Int,
  val successOnSubtle: Int,
  val warning: Int,
  val warningBg: Int,
  val warningOnSubtle: Int,
  val danger: Int,
  val dangerBg: Int,
  val dangerOnSubtle: Int
) {
  fun toneForeground(tone: WidgetTone): Int = when (tone) {
    WidgetTone.Neutral -> fg3
    WidgetTone.Brand -> brandTintFg
    // Badge text sits on the tinted background, so it must use the pair the
    // contrast guard measures for that surface, not the page-surface hue.
    WidgetTone.Success -> successOnSubtle
    WidgetTone.Warning -> warningOnSubtle
    WidgetTone.Danger -> dangerOnSubtle
  }

  fun toneBackground(tone: WidgetTone): Int = when (tone) {
    WidgetTone.Neutral -> track
    WidgetTone.Brand -> brandTint
    WidgetTone.Success -> successBg
    WidgetTone.Warning -> warningBg
    WidgetTone.Danger -> dangerBg
  }

  fun severityColor(severity: WidgetSeverity): Int = when (severity) {
    WidgetSeverity.Normal -> brand
    WidgetSeverity.Warning -> warning
    WidgetSeverity.Danger -> danger
  }
}

object WidgetPalettes {
  fun resolve(context: Context, preferences: UserPreferences): WidgetPalette {
    val systemDark = (context.resources.configuration.uiMode and
      Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    val dark = when (preferences.themeMode) {
      ThemeMode.Light -> false
      ThemeMode.Dark -> true
      ThemeMode.System -> systemDark
    }
    val palette = mochiPalette(context, preferences.themeSeed, dark)
    val status = WidgetStatusColors.forMode(dark)
    return WidgetPalette(
      isDark = dark,
      surfaceTop = palette.surfaceContainerLow.toArgb(),
      hairline = palette.outlineVariant.toArgb(),
      fg1 = palette.onSurface.toArgb(),
      fg2 = palette.onSurfaceVariant.toArgb(),
      fg3 = palette.onSurfaceVariant.toArgb(),
      fg4 = palette.onSurfaceVariant.toArgb(),
      brand = palette.primary.toArgb(),
      brandFill = palette.primary.toArgb(),
      onBrandFill = palette.onPrimary.toArgb(),
      brandTint = palette.primaryContainer.toArgb(),
      brandTintFg = palette.onPrimaryContainer.toArgb(),
      track = palette.surfaceContainerHighest.toArgb(),
      trackInner = palette.primaryContainer.toArgb(),
      success = status.success.toArgb(),
      successBg = status.successContainer.toArgb(),
      successOnSubtle = status.onSuccessContainer.toArgb(),
      warning = status.warning.toArgb(),
      warningBg = status.warningContainer.toArgb(),
      warningOnSubtle = status.onWarningContainer.toArgb(),
      danger = palette.error.toArgb(),
      dangerBg = palette.errorContainer.toArgb(),
      dangerOnSubtle = palette.onErrorContainer.toArgb()
    )
  }
}
