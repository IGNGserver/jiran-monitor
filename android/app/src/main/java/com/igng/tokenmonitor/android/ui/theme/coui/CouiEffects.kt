package com.igng.tokenmonitor.android.ui.theme.coui

import android.graphics.BlurMaskFilter
import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.IndicationNodeFactory
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.HoverInteraction
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.node.DelegatableNode
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import kotlinx.coroutines.launch
import kotlin.math.PI

/**
 * Calibrated ColorOS 17 (COUI 17) physical spring specs (`COUISpringForce` / `TouchMotion`).
 */
internal object CouiMotion {
  fun <T> folmeSpring(
    damping: Float,
    response: Float,
    visibilityThreshold: T? = null
  ): SpringSpec<T> {
    val omega = 2.0 * PI / response.toDouble()
    val stiffness = (omega * omega).toFloat()
    return spring(dampingRatio = damping, stiffness = stiffness, visibilityThreshold = visibilityThreshold)
  }

  /** COUI 17 COUISwitch toggle spring (response 0.4, bounce 0.3 -> damping 0.7). */
  val SwitchToggle: SpringSpec<Float> = folmeSpring(damping = 0.70f, response = 0.40f, visibilityThreshold = 0.0015f)
  /** COUI 17 COUISwitch drag follow spring (response 0.3, bounce 0). */
  val SwitchDrag: SpringSpec<Float> = folmeSpring(damping = 1.0f, response = 0.30f, visibilityThreshold = 0.0015f)
  /** COUI 17 COUISwitch post-drag snap spring (response 0.4, bounce 0.2 -> damping 0.8). */
  val SwitchAttach: SpringSpec<Float> = folmeSpring(damping = 0.80f, response = 0.40f, visibilityThreshold = 0.0015f)

  /** COUI 17 COUISegmentButtonLayout indicator position spring (response 0.4, bounce 0.1). */
  val SegmentIndicator: SpringSpec<Float> = folmeSpring(damping = 0.90f, response = 0.40f, visibilityThreshold = 0.001f)
  /** Dp-typed variant of [SegmentIndicator] for `animateDpAsState`. */
  val SegmentIndicatorDp: SpringSpec<Dp> = folmeSpring(damping = 0.90f, response = 0.40f, visibilityThreshold = 0.1.dp)
  /** COUI 17 card press tint spring (response 0.3, bounce 0 -> stiffness 438.65). */
  val CardPressTint: SpringSpec<Float> = spring(dampingRatio = 1.0f, stiffness = 438.65f, visibilityThreshold = 0.001f)
  /** COUI 17 button / capsule press sink spring. */
  val PressSink: SpringSpec<Float> = folmeSpring(damping = 0.85f, response = 0.24f, visibilityThreshold = 0.001f)
  /** COUI 17 button / capsule release bounce spring. */
  val PressRelease: SpringSpec<Float> = folmeSpring(damping = 0.68f, response = 0.36f, visibilityThreshold = 0.001f)
}

/**
 * Physical 1px-minimum COUI 17 divider thickness (`0.33.dp` rounded up to at least 1 pixel).
 */
@Composable
internal fun couiHairlineThickness(): Dp {
  val density = LocalDensity.current
  return remember(density) {
    with(density) { (0.33.dp.toPx() + 0.5f).toInt().coerceAtLeast(1).toDp() }
  }
}

/**
 * ColorOS 17 `COUIMaskEffectDrawable` press & hover indication.
 * Draws soft translucent state overlays rather than a Material radial ink ripple.
 */
internal data class CouiPressIndication(
  private val pressColor: Color,
  private val hoverColor: Color
) : IndicationNodeFactory {
  override fun create(interactionSource: InteractionSource): DelegatableNode =
    CouiPressIndicationNode(interactionSource, pressColor, hoverColor)
}

private class CouiPressIndicationNode(
  private val interactionSource: InteractionSource,
  private val pressColor: Color,
  private val hoverColor: Color
) : Modifier.Node(), DrawModifierNode {
  private val pressProgress = Animatable(0f)
  private val hoverProgress = Animatable(0f)

  override fun onAttach() {
    coroutineScope.launch {
      var pressCount = 0
      var hoverCount = 0
      interactionSource.interactions.collect { interaction ->
        when (interaction) {
          is PressInteraction.Press -> {
            pressCount++
            launch { pressProgress.animateTo(1f, CouiMotion.CardPressTint) }
          }
          is PressInteraction.Release, is PressInteraction.Cancel -> {
            pressCount = (pressCount - 1).coerceAtLeast(0)
            if (pressCount == 0) {
              launch { pressProgress.animateTo(0f, CouiMotion.CardPressTint) }
            }
          }
          is HoverInteraction.Enter -> {
            hoverCount++
            launch { hoverProgress.animateTo(1f, CouiMotion.CardPressTint) }
          }
          is HoverInteraction.Exit -> {
            hoverCount = (hoverCount - 1).coerceAtLeast(0)
            if (hoverCount == 0) {
              launch { hoverProgress.animateTo(0f, CouiMotion.CardPressTint) }
            }
          }
        }
      }
    }
  }

  override fun ContentDrawScope.draw() {
    drawContent()
    val hover = hoverProgress.value
    if (hover > 0.001f) {
      drawRect(hoverColor.copy(alpha = hoverColor.alpha * hover.coerceIn(0f, 1f)))
    }
    val press = pressProgress.value
    if (press > 0.001f) {
      drawRect(pressColor.copy(alpha = pressColor.alpha * press.coerceIn(0f, 1f)))
    }
  }
}

@Composable
internal fun rememberCouiIndication(colors: CouiColors): CouiPressIndication =
  remember(colors.pressOverlay, colors.hoverOverlay) {
    CouiPressIndication(colors.pressOverlay, colors.hoverOverlay)
  }

/**
 * ColorOS 17 flexible touch press sink (`COUITouchMotionAnimator`).
 * Gently scales down while pressed and springs back cleanly on release.
 */
@Composable
internal fun Modifier.couiPressScale(
  pressed: Boolean,
  enabled: Boolean = true,
  pressedScale: Float = 0.965f
): Modifier {
  val animate = motionEnabled()
  val scale by animateFloatAsState(
    targetValue = if (enabled && pressed) pressedScale else 1f,
    animationSpec = when {
      !animate -> snap()
      pressed -> CouiMotion.PressSink
      else -> CouiMotion.PressRelease
    },
    label = "couiPressScale"
  )
  return graphicsLayer {
    scaleX = scale
    scaleY = scale
  }
}

/**
 * Wide, velvety ColorOS 17 diffused capsule/circle elevation shadow using a hardware-accelerated
 * `BlurMaskFilter` (API 28+, falling back to `Modifier.shadow` on API 26–27).
 * Keep this *outside* any `.clip(...)` so the halo diffuses smoothly without clipping.
 */
@Composable
internal fun Modifier.couiSoftCapsuleShadow(
  color: Color,
  blurRadius: Dp,
  offsetY: Dp = 4.dp,
  spread: Dp = 0.dp
): Modifier {
  if (color.alpha <= 0.001f || blurRadius <= 0.dp) return this
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
    return shadow(
      elevation = (blurRadius * 0.55f).coerceAtLeast(1.dp),
      shape = CircleShape,
      ambientColor = color,
      spotColor = color
    )
  }
  val density = LocalDensity.current
  val blurPx = with(density) { blurRadius.toPx() }.coerceAtLeast(0.5f)
  val offsetYPx = with(density) { offsetY.toPx() }
  val spreadPx = with(density) { spread.toPx() }
  val argb = color.toArgb()
  val paint = remember(argb, blurPx) {
    android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
      style = android.graphics.Paint.Style.FILL
      this.color = argb
      maskFilter = BlurMaskFilter(blurPx, BlurMaskFilter.Blur.NORMAL)
    }
  }
  return drawBehind {
    val left = -spreadPx
    val top = offsetYPx - spreadPx
    val right = size.width + spreadPx
    val bottom = size.height + offsetYPx + spreadPx
    val radius = minOf(right - left, bottom - top) * 0.5f
    if (radius > 0f) {
      drawIntoCanvas { canvas ->
        canvas.nativeCanvas.drawRoundRect(left, top, right, bottom, radius, radius, paint)
      }
    }
  }
}

/**
 * Two-layer floating elevation shadow tuned for ColorOS 17 levitating chrome (floating
 * navigation capsule, circular glass top-bar buttons, and elevated capsules).
 */
@Composable
internal fun Modifier.couiFloatingChromeShadow(
  isDark: Boolean,
  prominent: Boolean = true
): Modifier {
  val ambient = if (isDark) {
    Color.Black.copy(alpha = if (prominent) 0.42f else 0.30f)
  } else {
    Color.Black.copy(alpha = if (prominent) 0.085f else 0.06f)
  }
  val drop = if (isDark) {
    Color.Black.copy(alpha = if (prominent) 0.52f else 0.36f)
  } else {
    Color.Black.copy(alpha = if (prominent) 0.095f else 0.065f)
  }
  return this
    .couiSoftCapsuleShadow(
      color = ambient,
      blurRadius = if (prominent) 22.dp else 14.dp,
      offsetY = if (prominent) 2.dp else 1.dp,
      spread = if (prominent) 1.dp else 0.dp
    )
    .couiSoftCapsuleShadow(
      color = drop,
      blurRadius = if (prominent) 12.dp else 7.dp,
      offsetY = if (prominent) 7.dp else 4.dp,
      spread = (-1).dp
    )
}

/**
 * ColorOS 17 Luminous Glass rim highlight ("凝光视效" 轮廓光) + optional touch spotlight.
 * Combines:
 * 1. A soft feathered inner white halo around the glass edge.
 * 2. An angled specular rim bright at top-left and bottom-right, softening across mid-edges.
 * 3. A whisper-thin outer hairline so light frosted chrome separates crisply over white cards.
 */
internal fun Modifier.couiLuminousRim(
  shape: Shape,
  topHighlight: Color,
  bottomHighlight: Color,
  strokeWidth: Dp = 1.2.dp,
  innerGlowAlpha: Float = -1f,
  spotlightCenter: Offset? = null,
  spotlightIntensity: Float = 0f,
  isDark: Boolean = false,
  outerHairline: Boolean = true
): Modifier = this
  .clip(shape)
  .drawWithContent {
    drawContent()
    val resolvedGlowAlpha = if (innerGlowAlpha >= 0f) innerGlowAlpha else if (isDark) 0.04f else 0.14f
    if (spotlightCenter != null && spotlightIntensity > 0.005f) {
      val radius = maxOf(size.width, size.height) * 0.62f
      val glowColor = if (isDark) Color.White.copy(alpha = 0.20f * spotlightIntensity)
      else Color.White.copy(alpha = 0.45f * spotlightIntensity)
      drawRect(
        brush = Brush.radialGradient(
          colors = listOf(glowColor, Color.Transparent),
          center = spotlightCenter,
          radius = radius.coerceAtLeast(1f)
        ),
        blendMode = if (isDark) BlendMode.Plus else BlendMode.SrcOver
      )
    }
    val outline = shape.createOutline(size, layoutDirection, this)
    val path = when (outline) {
      is Outline.Generic -> outline.path
      is Outline.Rounded -> Path().apply { addRoundRect(outline.roundRect) }
      is Outline.Rectangle -> Path().apply { addRect(outline.rect) }
    }
    if (resolvedGlowAlpha > 0.001f) {
      drawPath(
        path = path,
        color = Color.White.copy(alpha = resolvedGlowAlpha),
        style = Stroke(width = 3.2.dp.toPx())
      )
    }
    val strokePx = strokeWidth.toPx()
    val midAlpha = if (isDark) topHighlight.alpha * 0.18f else topHighlight.alpha * 0.42f
    val rimBrush = Brush.linearGradient(
      0.0f to topHighlight,
      0.26f to topHighlight.copy(alpha = midAlpha),
      0.52f to bottomHighlight.copy(alpha = bottomHighlight.alpha * 0.45f),
      0.78f to bottomHighlight.copy(alpha = bottomHighlight.alpha * 0.85f),
      1.0f to topHighlight.copy(alpha = topHighlight.alpha * (if (isDark) 0.55f else 0.88f)),
      start = Offset.Zero,
      end = Offset(size.width, size.height)
    )
    drawPath(path = path, brush = rimBrush, style = Stroke(width = strokePx))
    if (outerHairline) {
      drawPath(
        path = path,
        color = if (isDark) Color.White.copy(alpha = 0.12f) else Color.Black.copy(alpha = 0.06f),
        style = Stroke(width = 0.6.dp.toPx())
      )
    }
  }

/**
 * ColorOS 17 cards sit completely flat without an outer outline stroke in both light and dark
 * modes (`CouiPresets.Dark` uses `0x1AFFFFFF` on `#000000` with no border).
 */
internal fun Modifier.couiCardBorder(
  shape: Shape,
  colors: CouiColors
): Modifier = this

/**
 * Whisper-soft bottom gesture-area feather scrim drawn beneath the floating navigation capsule.
 * Kept intentionally light so scrolled cards remain visibly blurred right behind the capsule.
 */
@Composable
internal fun CouiFloatingBarScrim(
  pageColor: Color,
  modifier: Modifier = Modifier,
  height: Dp = 56.dp
) {
  Box(
    modifier = modifier
      .fillMaxWidth()
      .height(height)
      .background(
        Brush.verticalGradient(
          0f to Color.Transparent,
          0.45f to pageColor.copy(alpha = 0.24f),
          0.80f to pageColor.copy(alpha = 0.58f),
          1f to pageColor.copy(alpha = 0.86f)
        )
      )
  )
}
