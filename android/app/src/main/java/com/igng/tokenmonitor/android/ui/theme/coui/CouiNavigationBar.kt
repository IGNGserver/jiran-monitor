package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.tappableElement
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.core.topDestination
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.itos.coui.effect.CouiFloatingRenderer
import com.itos.coui.layout.Scaffold as KitScaffold
import com.itos.coui.navigation.CouiNavigationItem
import com.itos.coui.navigation.NavigationBar as KitNavigationBar

/** Extra bottom padding so scrollable lists clear the floating bottom capsule. */
internal val LocalCouiBottomClearance = staticCompositionLocalOf<Dp> { 0.dp }

/** True when [CouiFloatingNavigationScaffold] draws content edge-to-edge under the status bar. */
internal val LocalCouiFullBleedTop = staticCompositionLocalOf { false }

/**
 * Authentic ColorOS 17 (COUI 17) shell backed directly by `com.itos.coui`:
 * - API 34+: uses `com.itos.coui.layout.Scaffold` + `TopAppBarSurface` (native ColorOS 17
 *   progressive Gaussian blur behind the status bar) + `com.itos.coui.navigation.NavigationBar`
 *   with `CouiFloatingRenderer()` and `showSelectionIndicator = false` (zero gray selection box,
 *   zero fake outer border — identical to `COUI-Demo`).
 * - API 31–33: uses `com.itos.coui.layout.Scaffold` + `TopAppBarSurface` with a clean plain
 *   floating capsule fallback (no border, no selection box).
 * - API 26–30: clean plain floating capsule shell with zero API-31+ runtime dependencies.
 */
@Composable
internal fun CouiFloatingNavigationScaffold(
  currentRoute: String?,
  showBottomBar: Boolean,
  onSelect: (Destination) -> Unit,
  content: @Composable () -> Unit
) {
  val coui = LocalCouiColors.current
  val pageColor = coui?.pageBackground ?: MaterialTheme.colorScheme.background
  if (coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    CouiKitShell(
      currentRoute = currentRoute,
      showBottomBar = showBottomBar,
      coui = coui,
      pageColor = pageColor,
      onSelect = onSelect,
      content = content
    )
    return
  }
  PlainCouiShell(
    currentRoute = currentRoute,
    showBottomBar = showBottomBar,
    coui = coui,
    pageColor = pageColor,
    onSelect = onSelect,
    content = content
  )
}

@RequiresApi(31)
@Composable
private fun CouiKitShell(
  currentRoute: String?,
  showBottomBar: Boolean,
  coui: CouiColors,
  pageColor: Color,
  onSelect: (Destination) -> Unit,
  content: @Composable () -> Unit
) {
  val feedback = rememberAppHaptics()
  val density = LocalDensity.current
  val navBarHeight = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
  val imeOpen = WindowInsets.ime.getBottom(density) > 0
  val floatingRenderer = remember {
    if (Build.VERSION.SDK_INT >= 34) runCatching { CouiFloatingRenderer() }.getOrNull() else null
  }
  val activeRoute = topDestination(currentRoute)
  val selectedIndex = Destinations.all.indexOfFirst { it.route == activeRoute }.coerceAtLeast(0)
  val navItems = Destinations.all.map { item ->
    val vector = ImageVector.vectorResource(item.icon)
    CouiNavigationItem(title = item.label, icon = vector, selectedIcon = vector)
  }
  val barVisible = showBottomBar && !imeOpen

  // Each page renders its own `CouiPageScaffold` (`LargeTopAppBar` + live body blur).
  // The outer `KitScaffold` stays mounted and holds the floating `NavigationBar` in a stable
  // composition slot so `visible` drives COUI 17's native scale/blur hide & show on navigation.
  KitScaffold(
    modifier = Modifier.fillMaxSize(),
    containerColor = pageColor,
    windowInsets = WindowInsets(0),
    topBar = {},
    bottomBar = {
      if (Build.VERSION.SDK_INT >= 34 && floatingRenderer != null) {
        Box(Modifier.fillMaxWidth()) {
          KitNavigationBar(
            modifier = Modifier.align(Alignment.BottomCenter),
            renderer = floatingRenderer,
            items = navItems,
            selectedIndex = selectedIndex,
            visible = barVisible,
            selectedColor = (if (coui.isDark) Color.White else Color.Black).copy(alpha = 230f / 255f),
            unselectedColor = (if (coui.isDark) Color.White else Color.Black).copy(alpha = 122f / 255f),
            showSelectionIndicator = false,
            hapticFeedbackEnabled = true,
            dark = coui.isDark,
            onSelection = { idx ->
              val target = Destinations.all.getOrNull(idx) ?: return@KitNavigationBar
              if (target.route != activeRoute) {
                feedback.perform(HapticEvent.Selection)
                onSelect(target)
              }
            }
          )
        }
      } else if (barVisible) {
        val tappableBottom = WindowInsets.tappableElement.asPaddingValues().calculateBottomPadding()
        val bottomMargin = maxOf(
          if (tappableBottom > 0.dp) tappableBottom + 16.dp else 24.dp,
          navBarHeight + 6.dp
        )
        Box(
          modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = bottomMargin),
          contentAlignment = Alignment.BottomCenter
        ) {
          PlainFloatingNavCapsule(
            destinations = Destinations.all,
            selectedIndex = selectedIndex,
            coui = coui,
            onSelect = { target ->
              if (target.route != activeRoute) {
                feedback.perform(HapticEvent.Selection)
                onSelect(target)
              }
            }
          )
        }
      }
    }
  ) { innerPadding ->
    val measuredBottom = innerPadding.calculateBottomPadding()
    val bottomClearance = if (barVisible) maxOf(measuredBottom, 88.dp + navBarHeight) else navBarHeight
    CompositionLocalProvider(
      LocalCouiFullBleedTop provides true,
      LocalCouiBottomClearance provides bottomClearance
    ) {
      Box(Modifier.fillMaxSize()) {
        content()
      }
    }
  }
}

@Composable
private fun PlainCouiShell(
  currentRoute: String?,
  showBottomBar: Boolean,
  coui: CouiColors?,
  pageColor: Color,
  onSelect: (Destination) -> Unit,
  content: @Composable () -> Unit
) {
  val feedback = rememberAppHaptics()
  val navBarHeight = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
  val tappableBottom = WindowInsets.tappableElement.asPaddingValues().calculateBottomPadding()
  val bottomMargin = maxOf(
    if (tappableBottom > 0.dp) tappableBottom + 16.dp else 24.dp,
    navBarHeight + 6.dp
  )
  val bottomClearance = if (showBottomBar) 56.dp + bottomMargin + 12.dp else navBarHeight
  val activeRoute = topDestination(currentRoute)
  val selectedIndex = Destinations.all.indexOfFirst { it.route == activeRoute }.coerceAtLeast(0)

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(pageColor)
  ) {
    CompositionLocalProvider(
      LocalCouiFullBleedTop provides false,
      LocalCouiBottomClearance provides bottomClearance
    ) {
      Box(
        modifier = Modifier
          .fillMaxSize()
          .statusBarsPadding()
          .imePadding()
          .then(if (!showBottomBar) Modifier.windowInsetsPadding(WindowInsets.navigationBars) else Modifier)
      ) {
        content()
      }
    }
    if (showBottomBar && coui != null) {
      CouiFloatingBarScrim(
        pageColor = pageColor,
        modifier = Modifier.align(Alignment.BottomCenter),
        height = bottomMargin + 32.dp
      )
      PlainFloatingNavCapsule(
        destinations = Destinations.all,
        selectedIndex = selectedIndex,
        coui = coui,
        onSelect = { target ->
          if (target.route != activeRoute) {
            feedback.perform(HapticEvent.Selection)
            onSelect(target)
          }
        },
        modifier = Modifier
          .align(Alignment.BottomCenter)
          .padding(start = 16.dp, end = 16.dp, bottom = bottomMargin)
      )
    }
  }
}

@Composable
private fun PlainFloatingNavCapsule(
  destinations: List<Destination>,
  selectedIndex: Int,
  coui: CouiColors,
  onSelect: (Destination) -> Unit,
  modifier: Modifier = Modifier
) {
  val animate = motionEnabled()
  Row(
    modifier = modifier
      .widthIn(max = 420.dp)
      .fillMaxWidth()
      .height(56.dp)
      .couiFloatingChromeShadow(isDark = coui.isDark, prominent = true)
      .clip(CircleShape)
      .background(if (coui.isDark) Color(0xF01C1C1E) else Color(0xF5F6F6F7), CircleShape)
      .selectableGroup()
      .padding(horizontal = 12.dp),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalAlignment = Alignment.CenterVertically
  ) {
    destinations.forEachIndexed { index, item ->
      val active = index == selectedIndex
      val interaction = remember { MutableInteractionSource() }
      val activeColor = (if (coui.isDark) Color.White else Color.Black).copy(alpha = 230f / 255f)
      val inactiveColor = (if (coui.isDark) Color.White else Color.Black).copy(alpha = 122f / 255f)
      val tint by animateColorAsState(
        targetValue = if (active) activeColor else inactiveColor,
        animationSpec = if (animate) tween(150) else snap(),
        label = "couiPlainNavTint"
      )
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxHeight()
          .clip(CircleShape)
          .selectable(
            selected = active,
            interactionSource = interaction,
            indication = rememberCouiIndication(coui.copy(pressOverlay = Color.Transparent, hoverOverlay = Color.Transparent)),
            role = Role.Tab,
            onClick = { onSelect(item) }
          ),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
      ) {
        Icon(
          painter = painterResource(item.icon),
          contentDescription = null,
          modifier = Modifier.size(24.dp),
          tint = tint
        )
        Spacer(Modifier.height(2.dp))
        Text(
          text = item.label,
          style = MaterialTheme.typography.labelSmall.copy(
            fontSize = 10.sp,
            lineHeight = 12.sp,
            fontWeight = FontWeight.Medium
          ),
          color = tint,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
  }
}
