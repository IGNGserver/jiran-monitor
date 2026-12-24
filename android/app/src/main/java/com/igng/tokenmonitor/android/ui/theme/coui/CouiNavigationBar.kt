package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.annotation.DrawableRes
import androidx.annotation.RequiresApi
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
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
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.tappableElement
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.HapticsMode
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.core.topDestination
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.LocalHapticsMode
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.itos.coui.backdrop.ProvideCouiBackdrop
import com.itos.coui.backdrop.couiBackdrop
import com.itos.coui.backdrop.rememberCouiBackdrop
import com.itos.coui.effect.CouiFloatingRenderer
import com.itos.coui.navigation.CouiNavigationItem
import com.itos.coui.navigation.NavigationBar as KitNavigationBar

/** Extra bottom padding so scrollable lists clear the floating bottom capsule. */
internal val LocalCouiBottomClearance = staticCompositionLocalOf<Dp> { 0.dp }

/** True when [CouiFloatingNavigationScaffold] draws content edge-to-edge under the status bar. */
internal val LocalCouiFullBleedTop = staticCompositionLocalOf { false }

// Only the navigation glyphs change. The kit still owns the selection shape, tint and motion.
@DrawableRes
internal fun couiNavigationIcon(item: Destination): Int = when (item.icon) {
  Symbols.Poll -> R.drawable.coui_jiran_analysis
  Symbols.Heart -> R.drawable.coui_jiran_quota
  Symbols.Apps -> R.drawable.coui_jiran_controls
  else -> item.icon
}

/** Only compact windows come here. Wide rails and their insets belong to AdaptiveNavigation. */
@Composable
internal fun CouiFloatingNavigationScaffold(
  currentRoute: String?,
  showBottomBar: Boolean,
  onSelect: (Destination) -> Unit,
  content: @Composable () -> Unit
) {
  val colors = currentCouiColors()
  val feedback = rememberAppHaptics()
  val active = topDestination(currentRoute)
  val selected = Destinations.all.indexOfFirst { it.route == active }.coerceAtLeast(0)
  val barVisible = showBottomBar && WindowInsets.ime.getBottom(LocalDensity.current) == 0
  val navigate: (Destination) -> Unit = { item ->
    if (item.route != active) {
      feedback.perform(HapticEvent.Selection)
      onSelect(item)
    }
  }
  val navInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
  val tappable = WindowInsets.tappableElement.asPaddingValues().calculateBottomPadding()
  val margin = maxOf(if (tappable > 0.dp) tappable + 16.dp else 24.dp, navInset + 6.dp)
  val height = with(LocalDensity.current) { maxOf(56.dp, 12.sp.toDp() + 38.dp) }
  val plainBar: @Composable () -> Unit = {
    PlainFloatingNavCapsule(
      selected, colors, height, navigate,
      Modifier.padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = margin)
    )
  }
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    CouiKitNavigationHost(
      selected = selected,
      colors = colors,
      barVisible = barVisible,
      fallbackClearance = height + margin + 12.dp,
      navigate = navigate,
      plainBar = plainBar,
      content = content
    )
  } else {
    Box(
      Modifier.fillMaxSize().background(colors.pageBackground)
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Top))
        .imePadding()
    ) {
      CompositionLocalProvider(
        LocalCouiFullBleedTop provides false,
        LocalCouiBottomClearance provides if (barVisible) height + margin + 12.dp else 0.dp
      ) {
        Box(Modifier.fillMaxSize().then(
          if (barVisible) Modifier else Modifier.windowInsetsPadding(WindowInsets.navigationBars)
        )) { content() }
      }
      if (barVisible) {
        CouiFloatingBarScrim(colors.pageBackground, Modifier.align(Alignment.BottomCenter), margin + 32.dp)
        Box(Modifier.align(Alignment.BottomCenter)) { plainBar() }
      }
    }
  }
}

@RequiresApi(31)
@Composable
private fun CouiKitNavigationHost(
  selected: Int,
  colors: CouiColors,
  barVisible: Boolean,
  fallbackClearance: Dp,
  navigate: (Destination) -> Unit,
  plainBar: @Composable () -> Unit,
  content: @Composable () -> Unit
) {
  // Keep destination content in a normal Box rather than SubcomposeLayout so movableContentOf
  // transitions from Material's NavigationSuiteScaffold compose in the main composition pass.
  val backdrop = rememberCouiBackdrop()
  val density = LocalDensity.current
  var measuredBottomBar by remember { mutableStateOf(fallbackClearance) }
  Box(
    Modifier
      .fillMaxSize()
      .background(colors.pageBackground)
      .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))
      .couiKitImePadding()
  ) {
    Box(
      Modifier
        .fillMaxSize()
        .couiBackdrop(backdrop)
        .background(colors.pageBackground)
    ) {
      CompositionLocalProvider(
        LocalCouiFullBleedTop provides true,
        LocalCouiBottomClearance provides if (barVisible) measuredBottomBar else 0.dp
      ) {
        content()
      }
    }
    Box(
      Modifier
        .align(Alignment.BottomCenter)
        .fillMaxWidth()
        .onSizeChanged { size ->
          if (size.height > 0) {
            measuredBottomBar = with(density) { size.height.toDp() }
          }
        },
      contentAlignment = Alignment.BottomCenter
    ) {
      ProvideCouiBackdrop(backdrop) {
        BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
          if (Build.VERSION.SDK_INT >= 34 && motionEnabled() &&
            canUseFloatingBar(maxWidth.value, Destinations.all.size, LocalDensity.current.fontScale) &&
            KitFloatingBar(selected, colors, barVisible, navigate)
          ) return@BoxWithConstraints
          if (barVisible) plainBar()
        }
      }
    }
  }
}

@RequiresApi(34)
@Composable
private fun KitFloatingBar(
  selected: Int,
  colors: CouiColors,
  visible: Boolean,
  navigate: (Destination) -> Unit
): Boolean {
  val renderer = remember { runCatching { CouiFloatingRenderer() }.getOrNull() } ?: return false
  val items = Destinations.all.map { item ->
    CouiNavigationItem(title = item.label, icon = ImageVector.vectorResource(couiNavigationIcon(item)))
  }
  KitNavigationBar(
    renderer = renderer,
    items = items,
    selectedIndex = selected,
    visible = visible,
    selectedColor = colors.primaryText,
    showSelectionIndicator = true,
    hapticFeedbackEnabled = LocalHapticsMode.current != HapticsMode.Off,
    dark = colors.isDark,
    onSelection = { index -> Destinations.all.getOrNull(index)?.let(navigate) }
  )
  return true
}

/** Allow five full touch targets on a 320 dp phone and increase the capsule height for large type. */
@Composable
private fun PlainFloatingNavCapsule(
  selectedIndex: Int,
  colors: CouiColors,
  height: Dp,
  onSelect: (Destination) -> Unit,
  modifier: Modifier
) {
  val animate = motionEnabled()
  BoxWithConstraints(
    modifier.widthIn(max = 416.dp).fillMaxWidth().height(height)
      .couiFloatingChromeShadow(isDark = colors.isDark, prominent = true)
      .clip(CircleShape)
      .background(colors.floatingBarSurface)
  ) {
    val itemWidth = maxOf(48.dp, (maxWidth - 16.dp) / Destinations.all.size)
    Row(
      Modifier.fillMaxHeight().selectableGroup().horizontalScroll(rememberScrollState())
        .padding(horizontal = 8.dp, vertical = 4.dp),
      verticalAlignment = Alignment.CenterVertically
    ) {
      Destinations.all.forEachIndexed { index, item ->
        val active = index == selectedIndex
        val interaction = remember { MutableInteractionSource() }
        val tint by animateColorAsState(
          targetValue = if (active) colors.primaryText else colors.labelSecondary,
          animationSpec = if (animate) tween(150) else snap(),
          label = "couiNavTint"
        )
        Column(
          modifier = Modifier.width(itemWidth).fillMaxHeight()
            .clip(CircleShape)
            .background(if (active) colors.container8 else Color.Transparent)
            .focusOutline(interaction, CircleShape)
            .selectable(
              selected = active,
              interactionSource = interaction,
              indication = rememberCouiIndication(colors),
              role = Role.Tab,
              onClick = { onSelect(item) }
            ),
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.Center
        ) {
          Icon(painterResource(couiNavigationIcon(item)), null, Modifier.size(24.dp), tint = tint)
          Spacer(Modifier.height(2.dp))
          Text(
            item.label, color = tint, maxLines = 1, overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.labelSmall.copy(
              fontSize = 10.sp, lineHeight = 12.sp,
              fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium
            )
          )
        }
      }
    }
  }
}
