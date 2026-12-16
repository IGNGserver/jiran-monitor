package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.animation.core.*
import androidx.compose.runtime.*

object Timing {
  const val skeletonSweep = 1200
}

@Immutable
class AmbientMotion internal constructor(private val transition: InfiniteTransition) {
  /** The 0f..1f loop every ambient mark on screen reads, in step. */
  @Composable
  fun phase(periodMillis: Int): Float = transition.animateFloat(
    initialValue = 0f,
    targetValue = 1f,
    animationSpec = infiniteRepeatable(
      animation = tween(periodMillis, easing = LinearEasing),
      repeatMode = RepeatMode.Restart
    ),
    label = "ambientPhase"
  ).value
}

private val LocalAmbientMotion = compositionLocalOf<AmbientMotion?> { null }

/**
 * Hosts the single app-wide [InfiniteTransition].  Call once at the root; every
 * [rememberAmbientMotion] below it returns the same clock, so N shimmering marks cost one
 * animation instead of N and share a phase instead of drifting apart.
 */
@Composable
fun ProvideAmbientMotion(content: @Composable () -> Unit) {
  val transition = rememberInfiniteTransition(label = "ambientSweep")
  val motion = remember(transition) { AmbientMotion(transition) }
  CompositionLocalProvider(LocalAmbientMotion provides motion, content = content)
}

/**
 * The shared clock, or null when the caller sits above [ProvideAmbientMotion] (a preview,
 * or a test that renders one component in isolation).  Callers fall back to a private
 * transition in that case, which keeps every component usable on its own.
 */
@Composable
fun rememberAmbientMotion(): AmbientMotion? = LocalAmbientMotion.current
