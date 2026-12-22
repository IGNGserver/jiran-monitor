package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.foundation.OverscrollEffect
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.rememberOverscrollEffect
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.text.BasicText
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.itos.coui.layout.Scaffold as KitScaffold
import com.itos.coui.scroll.couiVerticalScroll
import com.itos.coui.scroll.rememberCouiOverscrollEffect
import com.itos.coui.theme.LocalCouiTextStyle
import com.itos.coui.text.CouiTextKind
import com.itos.coui.text.rememberCouiTextStyle
import com.itos.coui.topappbar.CouiTopAppBarDefaults
import com.itos.coui.topappbar.LargeTopAppBar as KitLargeTopAppBar
import com.itos.coui.topappbar.TopAppBar as KitTopAppBar
import com.itos.coui.topappbar.TopAppBarButtonGroup as KitTopAppBarButtonGroup

/** The shell reserves horizontal insets and the IME. Lists apply [content]'s padding
 * inside their scroll area so the backdrop can sample the actual reading surface.
 */
@Composable
internal fun CouiPageScaffold(
  title: String,
  scrollState: ScrollableState,
  modifier: Modifier = Modifier,
  onBack: (() -> Unit)? = null,
  onHome: (() -> Unit)? = null,
  isTopLevel: Boolean = onBack == null,
  actions: @Composable RowScope.() -> Unit = {},
  pinnedSubHeader: (@Composable (collapsedFraction: Float) -> Unit)? = null,
  content: @Composable (PaddingValues) -> Unit
) {
  val coui = LocalCouiColors.current
  if (coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    CouiKitPageScaffold(
      title = title,
      scrollState = scrollState,
      coui = coui,
      modifier = modifier,
      onBack = onBack,
      onHome = onHome,
      actions = actions,
      pinnedSubHeader = pinnedSubHeader,
      content = content
    )
    return
  }
  val bottomClearance = LocalCouiBottomClearance.current
  Column(
    modifier = modifier
      .fillMaxSize()
      .background(coui?.pageBackground ?: MaterialTheme.colorScheme.background)
      .then(if (!isTopLevel && bottomClearance <= 0.dp) Modifier.navigationBarsPadding() else Modifier)
  ) {
    if (onBack != null || onHome != null) {
      DetailBar(title = title, onBack = onBack, onHome = onHome, actions = actions)
    } else {
      PageHeading(title = title, trailing = { androidx.compose.foundation.layout.Row(content = actions) })
    }
    pinnedSubHeader?.invoke(0f)
    Box(Modifier.weight(1f).fillMaxWidth()) {
      content(PaddingValues(bottom = bottomClearance))
    }
  }
}

@RequiresApi(31)
@Composable
private fun CouiKitPageScaffold(
  title: String,
  scrollState: ScrollableState,
  coui: CouiColors,
  modifier: Modifier,
  onBack: (() -> Unit)?,
  onHome: (() -> Unit)?,
  actions: @Composable RowScope.() -> Unit,
  pinnedSubHeader: (@Composable (collapsedFraction: Float) -> Unit)?,
  content: @Composable (PaddingValues) -> Unit
) {
  val behavior = CouiTopAppBarDefaults.exitUntilCollapsedScrollBehavior(scrollState)
  val density = LocalDensity.current
  val outerBottom = LocalCouiBottomClearance.current
  // A collapsed rail can have only one pane. Its host already consumes all safe drawing insets.
  val fullBleed = LocalCouiFullBleedTop.current
  val pageBg = coui.pageBackground
  val collapse = motionEnabled()
  val titleContent: @Composable () -> Unit = {
    BasicText(
      text = title,
      modifier = Modifier.semantics { heading() },
      style = LocalCouiTextStyle.current.copy(color = coui.labelPrimary),
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
  val back: @Composable () -> Unit = {
    if (onBack != null) IconAction(Symbols.Back, stringResource(R.string.back), onBack)
  }
  val buttons: @Composable RowScope.() -> Unit = {
    actions()
    if (onHome != null) IconAction(Symbols.Home, stringResource(R.string.back_overview), onHome)
  }
  val toolbarActions: @Composable RowScope.() -> Unit = {
    if (Build.VERSION.SDK_INT >= 34) KitTopAppBarButtonGroup(content = buttons) else buttons()
  }

  KitScaffold(
    modifier = modifier.fillMaxSize().background(pageBg)
      .then(if (collapse) Modifier.nestedScroll(behavior.nestedScrollConnection) else Modifier),
    containerColor = pageBg,
    windowInsets = if (fullBleed) WindowInsets.systemBars.union(WindowInsets.displayCutout) else WindowInsets(0),
    topBar = {
      val insets = if (fullBleed) CouiTopAppBarDefaults.windowInsets else WindowInsets(0)
      val barColors = CouiTopAppBarDefaults.colors(
        backgroundColor = pageBg, titleColor = coui.labelPrimary, dark = coui.isDark
      )
      Column(Modifier.fillMaxWidth()) {
        CompositionLocalProvider(LocalCouiInTopAppBar provides true, LocalCouiInToolbarSurface provides true) {
          if (collapse) {
            BoxWithConstraints(Modifier.fillMaxWidth()) {
              val measure = rememberTextMeasurer()
              val expanded = remember(title, measure, maxWidth, density) {
                val available = with(density) { (maxWidth - 48.dp).toPx() }
                val style = TextStyle(fontSize = 40.sp)
                val width = measure.measure(title, style, maxLines = 1).size.width
                if (width <= available) TextStyle.Default
                else TextStyle(fontSize = (40f * available / width.coerceAtLeast(1)).coerceIn(26f, 40f).sp)
              }
              KitLargeTopAppBar(
                title = titleContent, navigationIcon = back, actions = toolbarActions,
                scrollBehavior = behavior, dark = coui.isDark, colors = barColors,
                windowInsets = insets, expandedTitleStyle = expanded, useCouiBlur = true
              )
            }
          } else {
            KitTopAppBar(
              title = titleContent, navigationIcon = back, actions = toolbarActions,
              dark = coui.isDark, colors = barColors, windowInsets = insets, useCouiBlur = true
            )
          }
        }
        if (pinnedSubHeader != null) {
          CompositionLocalProvider(LocalCouiInTopAppBar provides true, LocalCouiInToolbarSurface provides false) {
            pinnedSubHeader(if (collapse) behavior.state.collapsedFraction else 1f)
          }
        }
      }
    }
  ) { innerPadding ->
    val barPadding = remember(behavior.state, innerPadding, density, collapse) {
      if (collapse) behavior.state.contentPadding(innerPadding, density) else innerPadding
    }
    val mergedPadding = remember(barPadding, outerBottom) {
      object : PaddingValues {
        override fun calculateLeftPadding(layoutDirection: LayoutDirection) =
          barPadding.calculateLeftPadding(layoutDirection)
        override fun calculateRightPadding(layoutDirection: LayoutDirection) =
          barPadding.calculateRightPadding(layoutDirection)
        override fun calculateTopPadding() = barPadding.calculateTopPadding()
        override fun calculateBottomPadding() =
          maxOf(barPadding.calculateBottomPadding(), outerBottom)
      }
    }
    Box(Modifier.fillMaxSize().consumeWindowInsets(innerPadding)) {
      content(mergedPadding)
    }
  }
}

/** One owner for action semantics on both the kit surface and the compatibility bar. */
@Composable
internal fun CouiDetailContent(
  title: String,
  subtitle: String?,
  colors: CouiColors,
  onBack: (() -> Unit)?,
  onHome: (() -> Unit)?,
  actions: @Composable RowScope.() -> Unit
) {
  val style = if (Build.VERSION.SDK_INT >= 31) rememberCouiTextStyle(CouiTextKind.TopBar)
    else MaterialTheme.typography.titleLarge
  val button: @Composable (Int, String, () -> Unit) -> Unit = { icon, label, click ->
    if (Build.VERSION.SDK_INT >= 31) IconAction(icon, label, click)
    else CouiGlassOrbButton(icon, label, click, colors)
  }
  val trailing: @Composable RowScope.() -> Unit = {
    actions()
    if (onHome != null) button(Symbols.Home, stringResource(R.string.back_overview), onHome)
  }
  Layout(
    modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 4.dp),
    content = {
      Box { if (onBack != null) button(Symbols.Back, stringResource(R.string.back), onBack) }
      Column {
        Text(
          title, Modifier.semantics { heading() }, color = colors.labelPrimary, style = style,
          maxLines = 2, overflow = TextOverflow.Ellipsis
        )
        if (!subtitle.isNullOrBlank()) {
          Text(
            subtitle, color = colors.labelSecondary, style = MaterialTheme.typography.bodySmall,
            maxLines = 2, overflow = TextOverflow.Ellipsis
          )
        }
      }
      Row(verticalAlignment = Alignment.CenterVertically) {
        if (Build.VERSION.SDK_INT >= 34 && LocalCouiInToolbarSurface.current) {
          KitTopAppBarButtonGroup(content = trailing)
        } else trailing()
      }
    }
  ) { children, constraints ->
    // Measure the actual controls once. The title can then move below them in the same frame.
    val width = constraints.maxWidth
    val gap = 8.dp.roundToPx()
    val loose = constraints.copy(minWidth = 0, minHeight = 0)
    val back = children[0].measure(loose)
    val controls = children[2].measure(loose.copy(maxWidth = (width - back.width).coerceAtLeast(0)))
    val available = width - back.width - controls.width - gap * 2
    val buttonHeight = maxOf(back.height, controls.height)
    val below = buttonHeight > 0 && children[1].maxIntrinsicWidth(loose.maxHeight) > available
    val titleWidth = if (below) width - gap * 2 else available
    val titleSpace = if (below) buttonHeight + gap else 0
    val text = children[1].measure(
      loose.copy(maxWidth = titleWidth.coerceAtLeast(0), maxHeight = (loose.maxHeight - titleSpace).coerceAtLeast(0))
    )
    val height = constraints.constrainHeight(maxOf(buttonHeight, text.height + titleSpace))
    val bar = if (below) buttonHeight else height
    layout(width, height) {
      back.placeRelative(0, (bar - back.height) / 2)
      controls.placeRelative(width - controls.width, (bar - controls.height) / 2)
      if (below) text.placeRelative(gap, titleSpace)
      else text.placeRelative(back.width + gap, (bar - text.height) / 2)
    }
  }
}

/**
 * Secondary subtitle line positioned directly beneath an expanded `LargeTopAppBar` inside the
 * scrollable body (inferred from the Clock and Settings screens) so it scrolls smoothly beneath
 * the blurred top bar without crowding the collapsed single-line title.
 */
@Composable
internal fun CouiPageSubtitle(
  text: String,
  modifier: Modifier = Modifier,
  horizontalPadding: Dp = 24.dp
) {
  val coui = LocalCouiColors.current
  Text(
    text = text,
    style = MaterialTheme.typography.bodySmall.copy(fontSize = 13.sp, lineHeight = 18.sp),
    color = coui?.labelSecondary ?: MaterialTheme.colorScheme.onSurfaceVariant,
    modifier = modifier.padding(start = horizontalPadding, end = horizontalPadding, bottom = 10.dp)
  )
}

/** Lazily adds margins onto a dynamic `PaddingValues` (avoiding per-frame recomposition). */
@Composable
internal fun rememberCouiContentPadding(
  base: PaddingValues,
  start: Dp = 0.dp,
  end: Dp = 0.dp,
  top: Dp = 0.dp,
  bottom: Dp = 0.dp
): PaddingValues = remember(base, start, end, top, bottom) {
  object : PaddingValues {
    override fun calculateLeftPadding(layoutDirection: LayoutDirection) =
      base.calculateLeftPadding(layoutDirection) + if (layoutDirection == LayoutDirection.Ltr) start else end
    override fun calculateRightPadding(layoutDirection: LayoutDirection) =
      base.calculateRightPadding(layoutDirection) + if (layoutDirection == LayoutDirection.Ltr) end else start
    override fun calculateTopPadding() = base.calculateTopPadding() + top
    override fun calculateBottomPadding() = base.calculateBottomPadding() + bottom
  }
}

/**
 * Applies COUI 17 spring-damped inertial vertical scroll & rubber-band overscroll on API 31+
 * (even on short/empty screens), falling back to standard `verticalScroll` otherwise.
 */
@Composable
internal fun Modifier.couiScroll(
  state: ScrollState,
  enabled: Boolean = true
): Modifier {
  val isCoui = LocalIsCouiStyle.current
  return if (isCoui && motionEnabled() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && LocalView.current.display != null) {
    couiVerticalScroll(state = state, enabled = enabled)
  } else {
    verticalScroll(state = state, enabled = enabled)
  }
}

/** Returns an independent `CouiOverscrollEffect` per scrollable list when COUI 17 is active. */
@Composable
internal fun rememberCouiListOverscroll(): OverscrollEffect? {
  val isCoui = LocalIsCouiStyle.current
  if (isCoui && !motionEnabled()) return null
  return if (isCoui && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && LocalView.current.display != null) {
    rememberCouiOverscrollEffect()
  } else {
    rememberOverscrollEffect()
  }
}
