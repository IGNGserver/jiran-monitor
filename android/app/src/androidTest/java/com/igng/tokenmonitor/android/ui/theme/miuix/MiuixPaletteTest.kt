package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.SnapSpec
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.TweenSpec
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import com.igng.tokenmonitor.android.ui.theme.*
import org.junit.Assert.*
import org.junit.Test

class MiuixPaletteTest {
  @Test fun reducedMotionStopsEverySpatialAndOpacityTransition() {
    val still = listOf<FiniteAnimationSpec<Float>>(
      StillMotion.fastSpatialSpec<Float>(), StillMotion.defaultSpatialSpec<Float>(), StillMotion.slowSpatialSpec<Float>(),
      StillMotion.fastEffectsSpec<Float>(), StillMotion.defaultEffectsSpec<Float>(), StillMotion.slowEffectsSpec<Float>()
    )
    assertTrue(still.all { it is SnapSpec<*> && it.delay == 0 })
    val movement: FiniteAnimationSpec<Float> = MiuixMotion.defaultSpatialSpec<Float>()
    val opacity: FiniteAnimationSpec<Float> = MiuixMotion.defaultEffectsSpec<Float>()
    assertTrue(movement is SpringSpec<*> && movement.stiffness > 0f)
    assertTrue(opacity is TweenSpec<*> && opacity.durationMillis > 0)
  }

  @Test fun staticAccentsAndStatusTextRemainReadableOnGroupedSurfaces() {
    for (seed in ThemeSeedId.entries) for (dark in listOf(false, true)) {
      val base = staticScheme(seed, dark)
      val palette = miuixScheme(base, dark)
      fun checkPair(fg: Color, bg: Color, minimum: Float = 4.5f) {
        val a = fg.luminance()
        val b = bg.luminance()
        val ratio = (maxOf(a, b) + .05f) / (minOf(a, b) + .05f)
        assertTrue("$seed dark=$dark $fg on $bg contrast=$ratio", ratio >= minimum)
      }
      with(palette) {
        assertEquals(base.primary, primary)
        assertNotEquals(surface, surfaceContainerLow)
        for (bg in listOf(surface, surfaceContainerLow, surfaceContainer, surfaceContainerHigh, surfaceContainerHighest)) {
          checkPair(onSurface, bg)
          checkPair(onSurfaceVariant, bg)
          checkPair(primary, bg)
          checkPair(outline, bg, 3f)
        }
        for (status in listOf(success, warning, error)) {
          checkPair(status, surface)
          checkPair(status, surfaceContainerLow)
        }
        checkPair(onPrimary, primary)
        checkPair(onPrimaryContainer, primaryContainer)
        checkPair(onSecondaryContainer, secondaryContainer)
        checkPair(onTertiaryContainer, tertiaryContainer)
        checkPair(onSuccessContainer, successContainer)
        checkPair(onWarningContainer, warningContainer)
        checkPair(onErrorContainer, errorContainer)
      }
    }
  }
}
