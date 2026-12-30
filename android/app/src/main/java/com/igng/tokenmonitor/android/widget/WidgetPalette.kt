package com.igng.tokenmonitor.android.widget

import android.content.Context
import android.content.res.Configuration
import androidx.compose.ui.graphics.toArgb
import com.igng.tokenmonitor.android.data.local.ThemeMode
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.ui.theme.*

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
    val style = componentStyles.resolve(preferences.componentStyleId)
    val tokens = if (installedFrontends.resolve(preferences.componentStyleId).isMochi) {
      val palette = com.igng.tokenmonitor.android.ui.mochi.mochiPalette(context, preferences.themeSeed, dark)
      // Preserve the existing status/contrast roles, substitute the same Mochi surfaces as the app.
      staticScheme(preferences.themeSeed, dark).copy(
        surface = palette.surface, surfaceContainerLow = palette.surfaceContainerLow,
        onSurface = palette.onSurface, onSurfaceVariant = palette.onSurfaceVariant,
        primary = palette.primary, onPrimary = palette.onPrimary,
        primaryContainer = palette.primaryContainer, onPrimaryContainer = palette.onPrimaryContainer,
        surfaceContainerHighest = palette.surfaceContainerHighest, outlineVariant = palette.outlineVariant,
        error = palette.error, errorContainer = palette.errorContainer, onErrorContainer = palette.onErrorContainer
      )
    } else style.presentation.environment(context, preferences.themeSeed, dark).scheme
    return WidgetPalette(
      isDark = dark,
      surfaceTop = tokens.surfaceContainerLow.toArgb(),
      hairline = tokens.outlineVariant.toArgb(),
      fg1 = tokens.onSurface.toArgb(),
      fg2 = tokens.onSurfaceVariant.toArgb(),
      fg3 = tokens.onSurfaceVariant.toArgb(),
      fg4 = tokens.onSurfaceVariant.toArgb(),
      brand = tokens.primary.toArgb(),
      brandFill = tokens.primary.toArgb(),
      onBrandFill = tokens.onPrimary.toArgb(),
      brandTint = tokens.primaryContainer.toArgb(),
      brandTintFg = tokens.onPrimaryContainer.toArgb(),
      track = tokens.surfaceContainerHighest.toArgb(),
      trackInner = tokens.primaryContainer.toArgb(),
      success = tokens.success.toArgb(),
      successBg = tokens.successContainer.toArgb(),
      successOnSubtle = tokens.onSuccessContainer.toArgb(),
      warning = tokens.warning.toArgb(),
      warningBg = tokens.warningContainer.toArgb(),
      warningOnSubtle = tokens.onWarningContainer.toArgb(),
      danger = tokens.error.toArgb(),
      dangerBg = tokens.errorContainer.toArgb(),
      dangerOnSubtle = tokens.onErrorContainer.toArgb()
    )
  }
}
