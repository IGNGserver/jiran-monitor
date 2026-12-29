@file:OptIn(androidx.compose.material3.adaptive.ExperimentalMaterial3AdaptiveApi::class)
package com.igng.tokenmonitor.android.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfo
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity

/** Keep an indivisible navigation host on one side of a physical hinge.
 * Use actual window coordinates so the host can recompute its own width class.
 */
@Composable
internal fun FoldSafeArea(content: @Composable () -> Unit, supporting: (@Composable () -> Unit)? = null) {
  val folds = currentWindowAdaptiveInfo().windowPosture.hingeList.filter { it.isSeparating || it.isOccluding }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val density = LocalDensity.current
    val hinge = folds.firstOrNull { fold ->
      if (fold.isVertical) fold.bounds.left > 0 && fold.bounds.right < constraints.maxWidth
      else fold.bounds.top > 0 && fold.bounds.bottom < constraints.maxHeight
    }
    val space = with(density) {
      when {
        hinge == null -> Modifier
        !hinge.isVertical -> Modifier.absolutePadding(bottom = maxHeight - hinge.bounds.top.toDp())
        hinge.bounds.left >= constraints.maxWidth - hinge.bounds.right ->
          Modifier.absolutePadding(right = maxWidth - hinge.bounds.left.toDp())
        else -> Modifier.absolutePadding(left = hinge.bounds.right.toDp())
      }
    }
    Box(space.fillMaxSize()) { content() }
    if (supporting != null && hinge != null && !hinge.isVertical) {
      val start = with(density) { hinge.bounds.bottom.toDp() }
      if (maxHeight - start >= 180.dp) {
        Box(Modifier.padding(top = start).fillMaxSize()) { supporting() }
      }
    }
  }
}
