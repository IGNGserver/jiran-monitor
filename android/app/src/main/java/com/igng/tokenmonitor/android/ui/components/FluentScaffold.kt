package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.ui.components.FluentIcons
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.ui.theme.FluentMotion
import com.igng.tokenmonitor.android.ui.theme.FluentShapeDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentSpacingDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentTypeRamp
import com.igng.tokenmonitor.android.ui.theme.LocalFluentAdaptation
import com.igng.tokenmonitor.android.ui.theme.LocalFluentColors
import com.igng.tokenmonitor.android.ui.theme.fluentMotionEnabled

// ─── Fluent 2 structural layer ──────────────────────────────────────────────
//
// The previous UI mixed two unrelated header patterns: root tabs drew a bare
// padded Text, detail screens drew a Material TopAppBar.  Fluent 2 separates
// these deliberately:
//
//   • PageHeader      — the large-title header that opens a top-level page.
//                       It scrolls WITH the content (Fluent pages are
//                       "self-contained" surfaces, not bar + canvas).
//   • CommandBar/TopBar — a compact 48dp bar for task screens entered by
//                       drill-in.  Borderless at rest; it gains a hairline only
//                       once content scrolls under it, which is Fluent's rule
//                       for distinguishing "at top" from "detached".
//   • ListRow         — one canonical 48–56dp item layout used by every list in
//                       the app, replacing per-screen hand-rolled rows.

/** Minimum interactive height — Fluent mobile touch target. */
val FluentTouchMin = 48.dp

// ─── Page header (top-level tabs) ───────────────────────────────────────────

@Composable
fun FluentPageHeader(
  title: String,
  modifier: Modifier = Modifier,
  subtitle: String? = null,
  trailing: @Composable (() -> Unit)? = null
) {
  val colors = LocalFluentColors.current
  // `Scaffold.contentWindowInsets` is zeroed at the root because the bars own
  // their own insets; that is correct for the bottom nav, which calls
  // `navigationBarsPadding()`, but it meant nothing on the four root tabs applied a
  // *top* inset — only `FluentTopBar` did, and detail screens are the only ones
  // that draw it. On Android 15+ that put the page title under the status bar.
  Row(
    modifier
      .fillMaxWidth()
      .statusBarsPadding()
      .padding(
        start = FluentSpacingDefaults.l,
        end = FluentSpacingDefaults.l,
        top = FluentSpacingDefaults.l,
        bottom = FluentSpacingDefaults.s
      ),
    verticalAlignment = Alignment.CenterVertically
  ) {
    Column(Modifier.weight(1f)) {
      Text(
        title,
        style = FluentTypeRamp.largeTitle,
        color = colors.neutralForeground1,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
      if (subtitle != null) {
        Spacer(Modifier.height(FluentSpacingDefaults.xxs))
        Text(
          subtitle,
          style = FluentTypeRamp.caption1,
          color = colors.neutralForeground2,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
    if (trailing != null) {
      Spacer(Modifier.width(FluentSpacingDefaults.s))
      trailing()
    }
  }
}

// ─── Command bar (drill-in screens) ─────────────────────────────────────────

/**
 * 48dp Fluent top bar.  [scrolled] toggles the hairline divider — pass a value
 * derived from the screen's scroll state so the bar is borderless at rest.
 */
@Composable
fun FluentTopBar(
  title: String,
  modifier: Modifier = Modifier,
  onBack: (() -> Unit)? = null,
  onHome: (() -> Unit)? = null,
  scrolled: () -> Boolean = { false },
  subtitle: String? = null,
  actions: @Composable RowScope.() -> Unit = {}
) {
  val colors = LocalFluentColors.current
  // Read once per recomposition; the two paint sites below then agree on one value
  // instead of each re-reading the scroll-derived state.
  val scrolledNow = scrolled()
  Column(
    modifier
      .fillMaxWidth()
      .background(colors.neutralBackground1)
      .statusBarsPadding()
  ) {
    val scale = LocalFluentAdaptation.current.mediaScale
    Row(
      Modifier
        .fillMaxWidth()
        // min, not fixed: a 48 dp bar clips a 1.3× title instead of growing.
        .heightIn(min = if (scale > 1f) 56.dp else 48.dp)
        .padding(horizontal = FluentSpacingDefaults.xs),
      verticalAlignment = Alignment.CenterVertically
    ) {
      if (onBack != null) {
        FluentIconButton(
          icon = FluentIcons.ChevronLeft,
          contentDescription = "返回",
          onClick = onBack,
          tint = colors.neutralForeground1
        )
      }
      Column(
        Modifier
          .weight(1f)
          .padding(start = if (onBack != null) FluentSpacingDefaults.xs else FluentSpacingDefaults.s)
      ) {
        Text(
          title,
          style = FluentTypeRamp.title3,
          color = colors.neutralForeground1,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        if (subtitle != null) {
          Text(
            subtitle,
            style = FluentTypeRamp.caption2,
            color = colors.neutralForeground3,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
      }
      Row(
        horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.xxs),
        verticalAlignment = Alignment.CenterVertically
      ) {
        if (onHome != null) {
          FluentIconButton(
            icon = FluentIcons.Home,
            contentDescription = "首页",
            onClick = onHome,
            tint = colors.neutralForeground1
          )
        }
        actions()
      }
    }
    // Fixed 0.5 dp bottom hairline slot so toggling `scrolled` never shifts the
    // bar's measured height or paints stray strokes on the top/left/right edges.
    Box(
      Modifier
        .fillMaxWidth()
        .height(0.5.dp)
        .background(if (scrolledNow) colors.neutralStroke2 else Color.Transparent)
    )
  }
}

/**
 * Derives the "content has scrolled away from the top" flag that [FluentTopBar]
 * needs, for the two scrolling containers this app actually uses.
 *
 * Returned as a lambda rather than a `Boolean` on purpose.  Handing back the value
 * (`derivedStateOf { … }.value`) reads it *in composition*, so every time a scroll
 * crossed the 4 dp threshold the entire screen recomposed — a top bar's hairline is
 * not worth a full-screen recomposition per scrolled pixel.  A caller that reads the
 * lambda in a `DrawScope` (`drawBehind`) or in a `graphicsLayer` block pays for the
 * change only at the layer that draws it.
 */
@Composable
fun rememberScrolledFlag(scrollState: androidx.compose.foundation.ScrollState): () -> Boolean {
  val state = remember { derivedStateOf { scrollState.value > 4 } }
  return { state.value }
}

@Composable
fun rememberScrolledFlag(listState: LazyListState): () -> Boolean {
  val state = remember {
    derivedStateOf {
      listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 4
    }
  }
  return { state.value }
}

// ─── List row ───────────────────────────────────────────────────────────────

/**
 * Fluent 2 list item: 52dp default height, leading media slot, a primary line
 * with an optional supporting line, trailing meta, and an optional disclosure
 * chevron.  Everything that was previously hand-rolled per screen goes through
 * here so row rhythm stays uniform.
 */
/** Position of a virtualized row inside a grouped Fluent card surface. */
enum class ListGroupPosition { Single, First, Middle, Last }

/** Compute the group slot for [index] in a list of [count] virtualized rows. */
fun listGroupPosition(index: Int, count: Int): ListGroupPosition = when {
  count <= 1 -> ListGroupPosition.Single
  index <= 0 -> ListGroupPosition.First
  index >= count - 1 -> ListGroupPosition.Last
  else -> ListGroupPosition.Middle
}

@Composable
fun FluentListRow(
  primary: String,
  modifier: Modifier = Modifier,
  secondary: String? = null,
  tertiary: String? = null,
  leading: @Composable (() -> Unit)? = null,
  trailing: @Composable (() -> Unit)? = null,
  trailingPrimary: String? = null,
  trailingSecondary: String? = null,
  disclosure: Boolean = false,
  onClick: (() -> Unit)? = null,
  contentPadding: Dp = FluentSpacingDefaults.l,
  dividerAbove: Boolean = false,
  /**
   * Container corners for a row that *is* the group surface itself — the virtualized
   * case, where the rows cannot live inside one [FluentCardList] because that would
   * compose the whole fleet at once.  `null` keeps the original contract: the row is
   * transparent and an enclosing [FluentCardList] owns the fill, hairline and corners.
   */
  containerShape: Shape? = null,
  /** Draw the group hairline for a [containerShape] row. Ignored when the shape is null. */
  containerBorder: Boolean = false,
  /**
   * Preferred virtualized-group specifier: derives both corner shape and pixel-exact
   * outer edges (top/left/right on [ListGroupPosition.First], left/right on
   * [ListGroupPosition.Middle], left/right/bottom on [ListGroupPosition.Last], full
   * outline on [ListGroupPosition.Single]) without stacking double interior strokes.
   */
  groupPosition: ListGroupPosition? = null
) {
  val colors = LocalFluentColors.current
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val hovered = onClick != null && rememberFluentHover(interaction)
  val strokeColor = colors.neutralStroke3

  val effectiveShape: Shape? = when (groupPosition) {
    ListGroupPosition.Single -> FluentShapeDefaults.cardCorner
    ListGroupPosition.First -> listGroupShape(0, 2)
    ListGroupPosition.Middle -> RectangleShape
    ListGroupPosition.Last -> listGroupShape(1, 2)
    null -> containerShape
  }
  val containerFill = if (effectiveShape != null) colors.surfaceCard else Color.Transparent

  val groupBorderModifier = when (groupPosition) {
    ListGroupPosition.Single -> Modifier.border(0.5.dp, strokeColor, FluentShapeDefaults.cardCorner)
    ListGroupPosition.First -> Modifier.drawWithContent {
      drawContent()
      val strokePx = 0.5.dp.toPx()
      val half = strokePx / 2f
      val r = 8.dp.toPx()
      drawRoundRect(
        color = strokeColor,
        topLeft = Offset(half, half),
        size = Size(size.width - strokePx, size.height + r),
        cornerRadius = CornerRadius(r, r),
        style = Stroke(width = strokePx)
      )
    }
    ListGroupPosition.Middle -> Modifier.drawWithContent {
      drawContent()
      val strokePx = 0.5.dp.toPx()
      val half = strokePx / 2f
      drawLine(strokeColor, Offset(half, 0f), Offset(half, size.height), strokeWidth = strokePx)
      drawLine(
        strokeColor,
        Offset(size.width - half, 0f),
        Offset(size.width - half, size.height),
        strokeWidth = strokePx
      )
    }
    ListGroupPosition.Last -> Modifier.drawWithContent {
      drawContent()
      val strokePx = 0.5.dp.toPx()
      val half = strokePx / 2f
      val r = 8.dp.toPx()
      drawRoundRect(
        color = strokeColor,
        topLeft = Offset(half, -r),
        size = Size(size.width - strokePx, size.height + r - half),
        cornerRadius = CornerRadius(r, r),
        style = Stroke(width = strokePx)
      )
    }
    null -> if (effectiveShape != null && containerBorder) {
      Modifier.border(0.5.dp, strokeColor, effectiveShape)
    } else {
      Modifier
    }
  }

  val container = if (effectiveShape == null) {
    Modifier
  } else {
    Modifier
      .clip(effectiveShape)
      .background(containerFill)
      .then(groupBorderModifier)
  }

  val row: @Composable () -> Unit = {
    Row(
      Modifier
        .fillMaxWidth()
        .background(
          when {
            pressed -> colors.subtleBackgroundPressed
            hovered -> colors.subtleBackgroundHover
            else -> containerFill
          }
        )
        .heightIn(min = LocalFluentAdaptation.current.rowMinHeight)
        .padding(horizontal = contentPadding, vertical = FluentSpacingDefaults.m),
      verticalAlignment = Alignment.CenterVertically
    ) {
      if (leading != null) {
        leading()
        Spacer(Modifier.width(FluentSpacingDefaults.m))
      }
      Column(Modifier.weight(1f)) {
        Text(
          primary,
          style = FluentTypeRamp.body1,
          fontWeight = FontWeight.SemiBold,
          color = colors.neutralForeground1,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        if (secondary != null) {
          Spacer(Modifier.height(FluentSpacingDefaults.xxs))
          Text(
            secondary,
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground2,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
        if (tertiary != null) {
          Spacer(Modifier.height(FluentSpacingDefaults.xxs))
          Text(
            tertiary,
            style = FluentTypeRamp.caption2,
            color = colors.neutralForeground3,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
      }
      if (trailingPrimary != null || trailingSecondary != null) {
        Spacer(Modifier.width(FluentSpacingDefaults.m))
        Column(horizontalAlignment = Alignment.End) {
          if (trailingPrimary != null) {
            Text(
              trailingPrimary,
              style = FluentTypeRamp.title3,
              color = colors.neutralForeground1,
              maxLines = 1
            )
          }
          if (trailingSecondary != null) {
            Text(
              trailingSecondary,
              style = FluentTypeRamp.caption1,
              color = colors.neutralForeground2,
              maxLines = 1
            )
          }
        }
      }
      if (trailing != null) {
        Spacer(Modifier.width(FluentSpacingDefaults.s))
        trailing()
      }
      if (disclosure) {
        Spacer(Modifier.width(FluentSpacingDefaults.xs))
        DisclosureChevron()
      }
    }
  }

  val focusShape = effectiveShape ?: FluentShapeDefaults.controlCorner
  Box(
    modifier
      .then(container)
      .then(
        if (onClick != null) {
          Modifier.fluentClickable(
            interaction = interaction,
            onClick = onClick,
            role = Role.Button,
            focusShape = focusShape
          )
        } else Modifier
      )
  ) {
    Column(Modifier.fillMaxWidth()) {
      if (dividerAbove) {
        // Hairlines start at the content edge, not the container edge: a rule
        // that runs under the leading media reads as a container seam.  Horizontal, not
        // vertical: in a vertical list a vertical rule would be a column separator.
        Box(
          Modifier
            .fillMaxWidth()
            .padding(start = contentPadding)
            .height(0.5.dp)
            .background(colors.neutralStroke3)
        )
      }
      row()
    }
  }
}

/**
 * A grouped collection: rows share one surface and are separated by hairlines,
 * which is how Fluent groups homogeneous lists (as opposed to Material's "every
 * item is its own card").  Rows opt into their separator with
 * `FluentListRow(dividerAbove = index > 0)`.
 */
@Composable
fun FluentCardList(
  modifier: Modifier = Modifier,
  content: @Composable ColumnScope.() -> Unit
) {
  val colors = LocalFluentColors.current
  Column(
    modifier
      .fillMaxWidth()
      .clip(FluentShapeDefaults.cardCorner)
      .background(colors.surfaceCard)
      .border(0.5.dp, colors.neutralStroke3, FluentShapeDefaults.cardCorner),
    content = content
  )
}

/**
 * The shape one row of a virtualized grouped list wears.
 *
 * A `LazyColumn` cannot hand every row to one [FluentCardList] when the list may be
 * long (composing a whole fleet or pricing catalogue is what made those pages heavy),
 * so the grouping is distributed instead: the first row rounds its top, the last
 * rounds its bottom, and everything between stays square. A single-row list gets the
 * whole card shape. Shared so the device list and the pricing list cannot drift.
 */
fun listGroupShape(index: Int, count: Int, shape: androidx.compose.foundation.shape.CornerBasedShape = FluentShapeDefaults.cardCorner): Shape {
  val corner = shape.topStart
  val square = CornerSize(0.dp)
  return RoundedCornerShape(
    topStart = if (index == 0) corner else square,
    topEnd = if (index == 0) corner else square,
    bottomStart = if (index == count - 1) corner else square,
    bottomEnd = if (index == count - 1) corner else square
  )
}

// ─── Filter / period selector ───────────────────────────────────────────────

/**
 * The horizontal offset of a tab strip.  Saved rather than merely remembered: a strip
 * that has been scrolled to 自定义 / 对比 used to snap back to the first tab on every
 * rotation or configuration change, which reads as the selection having moved.
 */
@Composable
private fun rememberTabStripScrollState(): ScrollState =
  rememberSaveable(saver = ScrollState.Saver) { ScrollState(0) }

/**
 * Fluent "Tab" strip used for period and metric switching.  Material's
 * FilterChip and SegmentedButton both appeared in the old UI for the same job;
 * Fluent has one answer: a horizontally scrollable row of text tabs where the
 * selection is marked by a 2px brand underline plus foreground weight.
 */
@Composable
fun FluentTabStrip(
  options: List<String>,
  selectedIndex: Int,
  onSelect: (Int) -> Unit,
  modifier: Modifier = Modifier,
  /**
   * Horizontal inset.  It used to be baked in at 16 dp, which was invisible when the
   * strip sat directly on the page and a double indent when it sat inside a card that
   * already pads by 16 dp — 13 call sites, most of them inside a card.  The owner of
   * the container decides now; screens that put the strip on the page pass
   * [FluentSpacingDefaults.l].
   */
  contentPadding: Dp = 0.dp,
  /** Draw a 0.5 dp Fluent tab-list baseline under the strip (used for page-level tabs). */
  showTrack: Boolean = false
) {
  val colors = LocalFluentColors.current
  val scrollState = rememberTabStripScrollState()
  val tabBounds = remember { mutableStateMapOf<Int, Pair<Int, Int>>() }
  val motion = fluentMotionEnabled()
  LaunchedEffect(selectedIndex, tabBounds[selectedIndex]) {
    val bounds = tabBounds[selectedIndex] ?: return@LaunchedEffect
    val target = (bounds.first - bounds.second).coerceIn(0, scrollState.maxValue)
    if (scrollState.maxValue > 0) {
      if (motion) scrollState.animateScrollTo(target) else scrollState.scrollTo(target)
    }
  }
  Column(modifier.fillMaxWidth()) {
    Row(
      Modifier
        .fillMaxWidth()
        .horizontalScroll(scrollState)
        .padding(horizontal = contentPadding),
      horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.l)
    ) {
      options.forEachIndexed { index, label ->
        FluentTab(
          label = label,
          selected = index == selectedIndex,
          onClick = { onSelect(index) },
          modifier = Modifier.onGloballyPositioned { coords ->
            tabBounds[index] = coords.positionInParent().x.toInt() to coords.size.width
          }
        )
      }
    }
    if (showTrack) {
      Box(
        Modifier
          .fillMaxWidth()
          .height(0.5.dp)
          .background(colors.neutralStroke3)
      )
    }
  }
}

@Composable
private fun FluentTab(
  label: String,
  selected: Boolean,
  onClick: () -> Unit,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val hovered = rememberFluentHover(interaction)
  val weight = if (selected) FontWeight.SemiBold else FontWeight.Normal
  val fg by androidx.compose.animation.animateColorAsState(
    targetValue = when {
      pressed -> colors.neutralForeground1
      selected -> colors.brandForeground1
      hovered -> colors.neutralForeground1
      else -> colors.neutralForeground2
    },
    animationSpec = tween(FluentMotion.faster),
    label = "tabFg"
  )
  val indicatorProgress by animateFloatAsState(
    targetValue = if (selected) 1f else 0f,
    animationSpec = tween(FluentMotion.faster, easing = FluentMotion.standard),
    label = "tabIndicator"
  )
  Column(
    modifier
      // `selectable(role = Tab)` rather than `clickable`: the underline and the
      // semibold weight were the only thing carrying which tab was on, so the state
      // existed purely as paint.  This also gives the strip arrow-key traversal for
      // free on a keyboard / d-pad.
      .hoverable(interaction)
      .selectable(
        selected = selected,
        role = Role.Tab,
        interactionSource = interaction,
        indication = null,
        onClick = onClick
      )
      .then(
        Modifier.fluentFocusRing(
          interaction,
          FluentShapeDefaults.controlCorner,
          LocalFluentColors.current.neutralStroke1
        )
      )
      .heightIn(min = FluentTouchMin)
      .clip(FluentShapeDefaults.controlCorner)
      .background(
        when {
          pressed -> colors.subtleBackgroundPressed
          hovered -> colors.subtleBackgroundHover
          else -> Color.Transparent
        }
      )
      .padding(
        start = FluentSpacingDefaults.xs,
        end = FluentSpacingDefaults.xs,
        top = FluentSpacingDefaults.s,
        bottom = FluentSpacingDefaults.xs
      ),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.Center
  ) {
    Text(label, style = FluentTypeRamp.body1, fontWeight = weight, color = fg, maxLines = 1)
    Spacer(Modifier.height(FluentSpacingDefaults.xs))
    // Keep the 2.5 dp underline slot permanently allocated so switching selection
    // never shifts the text baseline between selected and unselected tabs.
    Box(
      Modifier
        .width(20.dp)
        .height(2.5.dp)
        .graphicsLayer {
          alpha = indicatorProgress
          scaleX = 0.4f + 0.6f * indicatorProgress
        }
        .clip(RoundedCornerShape(2.dp))
        .background(colors.brandForeground1)
    )
  }
}

/** Section grouping: an optional label plus content, Fluent's "group" rhythm. */
@Composable
fun FluentSection(
  modifier: Modifier = Modifier,
  title: String? = null,
  subtitle: String? = null,
  content: @Composable ColumnScope.() -> Unit
) {
  val colors = LocalFluentColors.current
  Column(modifier.fillMaxWidth()) {
    if (title != null) {
      Column(Modifier.padding(start = FluentSpacingDefaults.l, end = FluentSpacingDefaults.l, bottom = FluentSpacingDefaults.xs)) {
        Text(
          title,
          style = FluentTypeRamp.caption1,
          fontWeight = FontWeight.SemiBold,
          letterSpacing = 0.5.sp,
          color = colors.neutralForeground3
        )
        if (subtitle != null) {
          Text(
            subtitle,
            style = FluentTypeRamp.caption2,
            color = colors.neutralForeground3
          )
        }
      }
    }
    content()
  }
}
