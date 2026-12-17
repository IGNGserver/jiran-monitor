package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.LinearEasing
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.igng.tokenmonitor.android.ui.theme.rememberAmbientMotion
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.theme.Timing
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space



@Composable
fun SkeletonBox(
  modifier: Modifier = Modifier,
  height: Dp = 16.dp,
  shape: RoundedCornerShape = GroupShapes.cardCorner
) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val base = coui?.container8 ?: colors.onSurfaceVariant.copy(alpha = 0.12f)
  val highlight = coui?.container12 ?: colors.onSurfaceVariant.copy(alpha = 0.22f)
  val resolvedShape = if (coui != null && shape == GroupShapes.cardCorner) {
    com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile
  } else shape
  // The shimmer is the loading *affordance*; with motion suppressed the bones still
  // read as loading, they just stop sweeping.  An `infiniteRepeatable` with a zero
  // duration still recomposes forever, so the branch has to skip the transition
  // rather than shorten it.
  val motion = motionEnabled()
  // Shared with every other ambient mark on screen; see `ProvideAmbientMotion`. On first
  // load a dashboard shows a dozen boxes, and a private loop each is a dozen frame
  // clocks (and, with SSE frames recreating them, a dozen unrelated phases).
  val ambient = rememberAmbientMotion()
  val shift = when {
    !motion -> 0.5f
    ambient != null -> ambient.phase(Timing.skeletonSweep)
    else -> {
      val transition = rememberInfiniteTransition(label = "skeleton")
      transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
          animation = tween(Timing.skeletonSweep, easing = LinearEasing),
          repeatMode = RepeatMode.Restart
        ),
        label = "skeletonShift"
      ).value
    }
  }
  val brush = Brush.linearGradient(
    colors = listOf(base, highlight, base),
    start = Offset(shift * 400f - 200f, 0f),
    end = Offset(shift * 400f + 200f, 200f)
  )
  Box(
    modifier
      .height(height)
      .clip(resolvedShape)
      .background(brush)
      .then(if (coui == null) Modifier.border(0.5.dp, colors.outlineVariant, resolvedShape) else Modifier)
  )
}

@Composable
fun OverviewSkeleton() {
  Column(
    Modifier
      .fillMaxWidth()
      .padding(Space.l),
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    // Screen header: title3 + caption1 on the leading edge, live-status chip
    // (a controlCorner tag, not a pill) trailing.
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
      Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SkeletonBox(Modifier.size(width = 120.dp, height = 24.dp))
        SkeletonBox(Modifier.size(width = 160.dp, height = 16.dp))
      }
      SkeletonBox(
        Modifier.size(width = 72.dp, height = 20.dp),
        shape = GroupShapes.controlCorner
      )
    }
    // Hero card: the display-scale read-out plus its trailing qualifier, then the
    // secondary metric strip.
    AppCard {
      SkeletonBox(Modifier.fillMaxWidth(), height = 96.dp, shape = GroupShapes.cardCorner)
      Spacer(Modifier.height(Space.m))
      Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
        repeat(3) {
          SkeletonBox(Modifier.weight(1f), height = 56.dp)
        }
      }
    }
    AppCard {
      SkeletonBox(Modifier.size(width = 100.dp, height = 22.dp))
      Spacer(Modifier.height(Space.m))
      SkeletonBox(
        Modifier.fillMaxWidth(),
        height = 180.dp,
        shape = GroupShapes.largeCorner
      )
    }
    // Grouped list card: header + three stacked rows.
    AppCard {
      SkeletonBox(Modifier.size(width = 80.dp, height = 22.dp))
      Spacer(Modifier.height(Space.m))
      repeat(3) {
        SkeletonBox(Modifier.fillMaxWidth(), height = 36.dp)
        Spacer(Modifier.height(Space.s))
      }
    }
  }
}

@Composable
fun DevicesSkeleton() {
  Column(
    Modifier
      .fillMaxWidth()
      .padding(Space.l),
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    AppCard {
      SkeletonBox(Modifier.size(width = 120.dp, height = 22.dp))
      Spacer(Modifier.height(Space.m))
      SkeletonBox(Modifier.fillMaxWidth(), height = 160.dp)
    }
    repeat(4) {
      AppCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
          Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
            SkeletonBox(Modifier.size(width = 140.dp, height = 20.dp))
            SkeletonBox(Modifier.size(width = 100.dp, height = 16.dp))
          }
          SkeletonBox(Modifier.size(width = 56.dp, height = 22.dp))
        }
      }
    }
  }
}
