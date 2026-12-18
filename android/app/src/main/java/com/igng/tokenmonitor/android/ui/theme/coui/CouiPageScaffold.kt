package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.foundation.OverscrollEffect
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.text.BasicText
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.LocalPaneCount
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.itos.coui.layout.Scaffold as KitScaffold
import com.itos.coui.scroll.couiVerticalScroll
import com.itos.coui.scroll.rememberCouiOverscrollEffect
import com.itos.coui.theme.LocalCouiTextStyle
import com.itos.coui.topappbar.CouiTopAppBarDefaults
import com.itos.coui.topappbar.LargeTopAppBar as KitLargeTopAppBar
import com.itos.coui.topappbar.TopAppBarButtonGroup as KitTopAppBarButtonGroup

/**
 * Full-bleed ColorOS 17 page container matching `COUI-Demo` (`DemoApp` & `DemoSettingsPage`):
 * - API 31+: wraps `content` in `com.itos.coui.layout.Scaffold` so `LargeTopAppBar` (and any
 *   optional [pinnedSubHeader] such as `ChipTabRow` or `SearchBar`) sits in the sibling `topBar`
 *   slot and samples the real live scrolling body `CouiBackdrop` with progressive Gaussian blur.
 * - Secondary pages ([onBack] != null) perform COUI 17's signature curved-arc title collapse from
 *   the expanded `40.sp` header into the compact `52.dp` row beside the floating back orb.
 * - Top-level pages ([isTopLevel] == true) collapse the expanded title (`40.sp` -> `24.sp`) and
 *   include [LocalCouiBottomClearance] in the returned `PaddingValues.calculateBottomPadding()`.
 * - API 26–30: renders a clean non-collapsing fallback preserving identical layout contracts.
 *
 * Callers using `Column` + [couiScroll] must apply `.padding(innerPadding)` **after** `couiScroll`
 * so content scrolls underneath the frosted top bar.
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
      isTopLevel = isTopLevel,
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
  isTopLevel: Boolean,
  actions: @Composable RowScope.() -> Unit,
  pinnedSubHeader: (@Composable (collapsedFraction: Float) -> Unit)?,
  content: @Composable (PaddingValues) -> Unit
) {
  val behavior = CouiTopAppBarDefaults.exitUntilCollapsedScrollBehavior(scrollState)
  val density = LocalDensity.current
  val outerBottom = LocalCouiBottomClearance.current
  val isSplitPane = LocalPaneCount.current > 1
  val pageBg = coui.pageBackground
  val expandedTitleStyle = remember(title) {
    if (title.length > 10) TextStyle(fontSize = 30.sp) else TextStyle.Default
  }

  KitScaffold(
    modifier = modifier
      .fillMaxSize()
      .background(pageBg)
      .couiKitImePadding()
      .nestedScroll(behavior.nestedScrollConnection),
    containerColor = pageBg,
    windowInsets = if (isSplitPane) WindowInsets(0) else WindowInsets.systemBars.union(WindowInsets.displayCutout),
    topBar = {
      Column(Modifier.fillMaxWidth()) {
        KitLargeTopAppBar(
          title = {
            BasicText(
              text = title,
              style = LocalCouiTextStyle.current.copy(color = coui.labelPrimary),
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          },
          navigationIcon = {
            if (onBack != null) {
              CompositionLocalProvider(
                LocalCouiInTopAppBar provides true,
                LocalCouiInToolbarSurface provides true
              ) {
                val rendered = Build.VERSION.SDK_INT >= 34 && CouiKitTopBarOrbButton(
                  icon = Symbols.Back,
                  contentDescription = stringResource(R.string.back),
                  onClick = onBack,
                  coui = coui
                )
                if (!rendered) {
                  CouiKitCircleIconButton(
                    icon = Symbols.Back,
                    contentDescription = stringResource(R.string.back),
                    onClick = onBack,
                    coui = coui
                  )
                }
              }
            }
          },
          actions = {
            CompositionLocalProvider(
              LocalCouiInTopAppBar provides true,
              LocalCouiInToolbarSurface provides true
            ) {
              if (Build.VERSION.SDK_INT >= 34) {
                KitTopAppBarButtonGroup {
                  actions()
                  if (onHome != null) {
                    val rendered = CouiKitTopBarOrbButton(
                      icon = Symbols.Home,
                      contentDescription = stringResource(R.string.back_overview),
                      onClick = onHome,
                      coui = coui
                    )
                    if (!rendered) {
                      CouiKitCircleIconButton(
                        icon = Symbols.Home,
                        contentDescription = stringResource(R.string.back_overview),
                        onClick = onHome,
                        coui = coui
                      )
                    }
                  }
                }
              } else {
                actions()
                if (onHome != null) {
                  CouiKitCircleIconButton(
                    icon = Symbols.Home,
                    contentDescription = stringResource(R.string.back_overview),
                    onClick = onHome,
                    coui = coui
                  )
                }
              }
            }
          },
          scrollBehavior = behavior,
          dark = coui.isDark,
          colors = CouiTopAppBarDefaults.colors(
            backgroundColor = pageBg,
            titleColor = coui.labelPrimary,
            dark = coui.isDark
          ),
          windowInsets = if (isSplitPane) WindowInsets(0) else CouiTopAppBarDefaults.windowInsets,
          expandedTitleStyle = expandedTitleStyle,
          useCouiBlur = true
        )
        if (pinnedSubHeader != null) {
          CompositionLocalProvider(
            LocalCouiInTopAppBar provides true,
            LocalCouiInToolbarSurface provides false
          ) {
            pinnedSubHeader(behavior.state.collapsedFraction)
          }
        }
      }
    }
  ) { innerPadding ->
    val barPadding = remember(behavior.state, innerPadding, density) {
      behavior.state.contentPadding(innerPadding, density)
    }
    val mergedPadding = remember(barPadding, outerBottom, isTopLevel) {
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

/**
 * Secondary subtitle line positioned directly beneath an expanded `LargeTopAppBar` inside the
 * scrollable body (matching ColorOS 17 Clock/Settings headers) so it scrolls smoothly beneath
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
  return if (isCoui && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && LocalView.current.display != null) {
    couiVerticalScroll(state = state, enabled = enabled)
  } else {
    verticalScroll(state = state, enabled = enabled)
  }
}

/** Returns an independent `CouiOverscrollEffect` per scrollable list when COUI 17 is active. */
@Composable
internal fun rememberCouiListOverscroll(): OverscrollEffect? {
  val isCoui = LocalIsCouiStyle.current
  return if (isCoui && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && LocalView.current.display != null) {
    rememberCouiOverscrollEffect()
  } else {
    rememberOverscrollEffect()
  }
}
