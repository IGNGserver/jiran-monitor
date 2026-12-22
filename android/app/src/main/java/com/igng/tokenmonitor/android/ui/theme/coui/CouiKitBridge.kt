package com.igng.tokenmonitor.android.ui.theme.coui

import android.app.Activity
import android.content.ContextWrapper
import android.os.Build
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.annotation.RequiresApi
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import com.igng.tokenmonitor.android.data.local.HapticsMode
import com.igng.tokenmonitor.android.ui.LocalPaneCount
import com.igng.tokenmonitor.android.ui.haptics.LocalHapticsMode
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.itos.coui.backdrop.CouiBackdrop
import com.itos.coui.backdrop.ProvideCouiBackdrop
import com.itos.coui.backdrop.couiBackdrop
import com.itos.coui.backdrop.rememberCouiBackdrop
import com.itos.coui.button.Button as KitButton
import com.itos.coui.button.CouiButtonDefaults
import com.itos.coui.button.CouiButtonStyle
import com.itos.coui.checkbox.Checkbox as KitCheckbox
import com.itos.coui.chip.ChipTabRow as KitChipTabRow
import com.itos.coui.chip.CouiChipTabItem
import com.itos.coui.dialog.CouiDialogAction
import com.itos.coui.dialog.CouiDialogActionStyle
import com.itos.coui.dialog.CouiDialogDefaults
import com.itos.coui.dialog.CouiDialogPlacement
import com.itos.coui.dialog.Dialog as KitDialog
import com.itos.coui.effect.CouiFloatingRenderer
import com.itos.coui.effect.LocalCouiContourGlowEnabled
import com.itos.coui.layout.CouiPageDefaults
import com.itos.coui.layout.Divider as KitDivider
import com.itos.coui.layout.rememberCouiImeInsets
import com.itos.coui.menu.CouiMenuDefaults
import com.itos.coui.menu.CouiMenuItem
import com.itos.coui.menu.Menu as KitMenu
import com.itos.coui.menu.ProvideCouiMenuBackdrop
import com.itos.coui.menu.rememberCouiWindowBackdrop
import com.itos.coui.picker.CalendarPicker as KitCalendarPicker
import com.itos.coui.picker.CouiCalendarDefaults
import com.itos.coui.progressbar.ProgressBar as KitProgressBar
import com.itos.coui.radiobutton.RadioButton as KitRadioButton
import com.itos.coui.search.SearchBar as KitSearchBar
import com.itos.coui.search.rememberCouiSearchBarState
import com.itos.coui.segmentbutton.SegmentedControl as KitSegmentedControl
import com.itos.coui.shape.CouiCapsuleShape
import com.itos.coui.shape.CouiShape
import com.itos.coui.switch.Switch as KitSwitch
import com.itos.coui.text.CouiTextKind
import com.itos.coui.text.Text as KitText
import com.itos.coui.text.rememberCouiTextStyle
import com.itos.coui.textfield.TextField as KitTextField
import com.itos.coui.theme.Coui
import com.itos.coui.theme.CouiColorScheme
import com.itos.coui.theme.CouiPresets
import com.itos.coui.theme.CouiStyle
import com.itos.coui.theme.CouiTheme
import com.itos.coui.theme.CouiThemeDefaults
import com.itos.coui.theme.LocalCouiContentColor
import com.itos.coui.theme.LocalCouiTextStyle
import com.itos.coui.topappbar.CouiToolbarStyle
import com.itos.coui.topappbar.CouiTopAppBarButtonDefaults
import com.itos.coui.topappbar.CouiTopAppBarDefaults
import com.itos.coui.topappbar.ProvideCouiTopAppBarBlur
import com.itos.coui.topappbar.TopAppBarButton as KitTopAppBarButton
import com.itos.coui.topappbar.TopAppBarSurface as KitTopAppBarSurface
import java.time.LocalDate

/**
 * Holds the sibling opaque `CouiBackdrop` created by `PageHeading` when rendered outside
 * a `LargeTopAppBar`, so trailing `TopAppBarButton` pills never self-sample.
 * Stored as `Any?` so API 26–30 runtimes never resolve `CouiBackdrop` eagerly.
 */
internal val LocalCouiHeaderBackdrop = staticCompositionLocalOf<Any?> { null }

/**
 * True while composing inside a COUI `LargeTopAppBar` / `TopAppBar` action slot or its
 * pinned sub-header inside `Scaffold.topBar`. Allows `IconAction`, `ActionButton`,
 * `CouiGlassCapsuleButton`, and `SectionTabs` to adopt real floating glass top-bar surfaces
 * and sample the live scrolling body backdrop directly without creating an opaque host.
 */
internal val LocalCouiInTopAppBar = staticCompositionLocalOf { false }

/** True specifically inside a `TopAppBarSurface` (so `LocalCouiToolbarBackdrop` exists). */
internal val LocalCouiInToolbarSurface = staticCompositionLocalOf { false }

/**
 * Bridges `com.itos.coui`'s content locals with Material 3 `LocalContentColor` / `LocalTextStyle`
 * so any `Text` or `Icon` inside `LargeTopAppBar`, `TopAppBarButton`, `Button`, or `Dialog`
 * inherits COUI's dynamic typography and foreground tint. Only affects `com.itos.coui.*` nodes.
 */
@RequiresApi(31)
internal fun initCouiKitStyle() {
  runCatching {
    Coui.initialize(object : CouiStyle {
      @Composable
      override fun themeDefaults(dark: Boolean) =
        CouiThemeDefaults(if (dark) CouiPresets.Dark else CouiPresets.Light)

      @Composable
      override fun ProvideContent(
        color: Color,
        textStyle: TextStyle?,
        mergeTextStyle: Boolean,
        content: @Composable () -> Unit
      ) {
        val resolvedColor = if (color.isSpecified) color else LocalContentColor.current
        val resolvedStyle = if (mergeTextStyle) LocalTextStyle.current.merge(textStyle)
        else textStyle ?: TextStyle.Default
        CompositionLocalProvider(
          LocalContentColor provides resolvedColor,
          LocalCouiContentColor provides resolvedColor,
          LocalTextStyle provides resolvedStyle,
          LocalCouiTextStyle provides resolvedStyle,
          content = content
        )
      }

      @Composable
      override fun minimumInteractiveComponentSize(): Modifier = Modifier.minimumInteractiveComponentSize()
    })
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitThemeProvider(
  coui: CouiColors,
  content: @Composable () -> Unit
) {
  val scheme = remember(coui) {
    val base = if (coui.isDark) CouiPresets.Dark else CouiPresets.Light
    val opaqueDarkCard = Color(CouiSpecs.DARK_CARD_BG).compositeOver(Color(CouiSpecs.DARK_PAGE_BG))
    CouiColorScheme(
      accent = coui.primary,
      onAccent = coui.onPrimary,
      surface = base.surface,
      container = base.container,
      onSurface = coui.labelPrimary,
      onSurfaceVariant = coui.labelSecondary,
      outlineVariant = base.outlineVariant,
      accentOnSurface = coui.primaryText,
      checkboxAccent = coui.primary,
      menuCheckboxAccent = coui.primaryText,
      background = base.background,
      card = if (coui.isDark) opaqueDarkCard else base.card,
      controlAccentOverride = coui.primary
    )
  }
  CouiTheme(
    darkTheme = coui.isDark,
    colorScheme = scheme,
    materialTint = Color.Transparent
  ) {
    ProvideCouiTopAppBarBlur(useComposeBlur = false) {
      CompositionLocalProvider(LocalCouiContourGlowEnabled provides true) {
        // Install the window-level backdrop once at the static opaque root (matching COUI-Demo
        // DemoHostActivity) so Menu, Dialog, and BottomSheet across all activities get live blur.
        ProvideCouiMenuBackdrop(isolateContent = false) { windowSource ->
          Box(
            Modifier
              .fillMaxSize()
              .background(coui.pageBackground)
              .then(windowSource)
          ) {
            content()
          }
        }
      }
    }
  }
}

@RequiresApi(31)
@Composable
internal fun hasCouiWindow(): Boolean {
  val view = LocalView.current
  return remember(view) {
    if (generateSequence(view) { it.parent as? View }.any { it is DialogWindowProvider }) return@remember true
    var ctx = view.context
    while (ctx is ContextWrapper && ctx !is Activity) ctx = ctx.baseContext
    (ctx as? Activity)?.window != null
  }
}

@RequiresApi(31)
@Composable
internal fun Modifier.couiKitImePadding(): Modifier =
  if (hasCouiWindow()) windowInsetsPadding(rememberCouiImeInsets()) else this

@RequiresApi(31)
@Composable
internal fun CouiKitLocalBackdropHost(
  backgroundColor: Color,
  modifier: Modifier = Modifier,
  contentAlignment: Alignment = Alignment.TopStart,
  content: @Composable BoxScope.(CouiBackdrop) -> Unit
) {
  val backdrop = rememberCouiBackdrop()
  Box(modifier = modifier, contentAlignment = contentAlignment) {
    Box(
      Modifier
        .matchParentSize()
        .couiBackdrop(backdrop)
        .background(backgroundColor)
    )
    content(backdrop)
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitHeaderBackdropWrapper(
  backgroundColor: Color,
  modifier: Modifier = Modifier,
  content: @Composable () -> Unit
) {
  if (Build.VERSION.SDK_INT >= 34) {
    CouiKitLocalBackdropHost(backgroundColor = backgroundColor, modifier = modifier) { backdrop ->
      CompositionLocalProvider(LocalCouiHeaderBackdrop provides backdrop, content = content)
    }
  } else {
    Box(modifier = modifier) { content() }
  }
}

/** Use the kit's toolbar material and shadow for floating actions. */
@RequiresApi(34)
@Composable
internal fun couiDemoToolbarStyle(coui: CouiColors): CouiToolbarStyle {
  val density = LocalDensity.current.density
  val contour = LocalCouiContourGlowEnabled.current
  val topBarStyle = rememberCouiTextStyle(CouiTextKind.TopBar)
  return CouiTopAppBarButtonDefaults.style(coui.isDark).copy(
    contentColor = coui.labelPrimary,
    textStyle = topBarStyle,
    cursorColor = coui.primary,
    material = { capsule -> CouiTopAppBarButtonDefaults.systemMaterial(coui.isDark, capsule) },
    shadow = { capsule -> CouiTopAppBarButtonDefaults.shadow(coui.isDark, capsule, density, contour, alphaScale = 1f) }
  )
}

@RequiresApi(31)
@Composable
internal fun CouiKitHomeTitle(
  text: String,
  color: Color,
  modifier: Modifier = Modifier
) {
  KitText(
    text = text,
    kind = CouiTextKind.HomeTitle,
    color = color,
    modifier = modifier.semantics { heading() },
    textAlign = TextAlign.Start,
    maxLines = 2,
    overflow = TextOverflow.Ellipsis
  )
}

@RequiresApi(31)
@Composable
internal fun CouiKitDivider(
  startIndent: Dp,
  endIndent: Dp,
  color: Color
) {
  KitDivider(startIndent = startIndent, endIndent = endIndent, color = color)
}

@RequiresApi(31)
@Composable
internal fun CouiKitButton(
  label: String,
  onClick: () -> Unit,
  variant: ActionStyle,
  enabled: Boolean,
  filledWidth: Boolean,
  leadingIcon: Int?,
  coui: CouiColors,
  modifier: Modifier = Modifier
) {
  val kitStyle = when (variant) {
    ActionStyle.Filled -> CouiButtonStyle.Primary
    ActionStyle.Subtle, ActionStyle.Outline -> CouiButtonStyle.Secondary
    ActionStyle.Quiet -> CouiButtonStyle.Transparent
  }
  val colors = when (variant) {
    ActionStyle.Filled -> CouiButtonDefaults.primaryColors(coui.primary).copy(content = coui.onPrimary)
    ActionStyle.Subtle, ActionStyle.Outline -> CouiButtonDefaults.secondaryColors(coui.isDark)
    ActionStyle.Quiet -> CouiButtonDefaults.transparentColors(coui.isDark).copy(
      content = coui.primaryText
    )
  }
  val padding = when (variant) {
    ActionStyle.Quiet -> PaddingValues(horizontal = 10.dp, vertical = 4.dp)
    else -> CouiButtonDefaults.contentPadding
  }
  val showContour = variant != ActionStyle.Quiet && LocalCouiContourGlowEnabled.current
  CompositionLocalProvider(LocalCouiContourGlowEnabled provides showContour) {
    KitButton(
      modifier = modifier.heightIn(min = 48.dp).then(if (filledWidth) Modifier.fillMaxWidth() else Modifier),
      onClick = onClick,
      enabled = enabled,
      dark = coui.isDark,
      style = kitStyle,
      colors = colors,
      contentPadding = padding
    ) {
      if (leadingIcon != null) {
        Icon(
          painter = painterResource(leadingIcon),
          contentDescription = null,
          modifier = Modifier.size(18.dp),
          tint = if (enabled) colors.content else colors.disabledContent
        )
        Spacer(Modifier.width(6.dp))
      }
      if (variant == ActionStyle.Quiet) {
        Text(
          text = label,
          style = MaterialTheme.typography.labelLarge.copy(
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium
          ),
          color = if (enabled) colors.content else colors.disabledContent,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      } else {
        KitText(
          text = label,
          kind = CouiTextKind.Button,
          color = if (enabled) colors.content else colors.disabledContent,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitCircleIconButton(
  icon: Int,
  contentDescription: String,
  onClick: () -> Unit,
  coui: CouiColors,
  active: Boolean = false,
  enabled: Boolean = true,
  size: Dp = 40.dp,
  modifier: Modifier = Modifier
) {
  if (!motionEnabled()) {
    IconAction(
      icon, contentDescription, onClick,
      modifier = modifier.background(if (active) coui.primaryContainer else coui.container8, CouiCapsuleShape),
      enabled = enabled, tint = if (active) coui.primaryText else coui.labelPrimary, iconSize = 19.dp
    )
    return
  }
  val baseColors = CouiButtonDefaults.secondaryColors(coui.isDark)
  val colors = if (active) {
    baseColors.copy(surface = coui.primaryContainer, content = coui.primaryText)
  } else {
    baseColors
  }
  KitButton(
    modifier = modifier.minimumInteractiveComponentSize().size(size),
    onClick = onClick,
    enabled = enabled,
    dark = coui.isDark,
    style = CouiButtonStyle.Secondary,
    colors = colors,
    contentPadding = PaddingValues(0.dp)
  ) {
    Icon(
      painter = painterResource(icon),
      contentDescription = contentDescription,
      modifier = Modifier.size(19.dp),
      tint = if (enabled) colors.content else colors.disabledContent
    )
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitCircleGlyphButton(
  glyph: String,
  contentDescription: String,
  onClick: () -> Unit,
  coui: CouiColors,
  enabled: Boolean = true,
  size: Dp = 36.dp,
  modifier: Modifier = Modifier
) {
  if (!motionEnabled()) {
    ActionButton(glyph, onClick, modifier, ActionStyle.Subtle, enabled, contentDescription = contentDescription)
    return
  }
  val colors = CouiButtonDefaults.secondaryColors(coui.isDark)
  KitButton(
    modifier = modifier
      .minimumInteractiveComponentSize()
      .size(size)
      .semantics { this.contentDescription = contentDescription },
    onClick = onClick,
    enabled = enabled,
    dark = coui.isDark,
    style = CouiButtonStyle.Secondary,
    colors = colors,
    contentPadding = PaddingValues(0.dp)
  ) {
    Text(
      text = glyph,
      style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Medium),
      color = if (enabled) colors.content else colors.disabledContent
    )
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitSwitch(
  checked: Boolean,
  onCheckedChange: ((Boolean) -> Unit)?,
  enabled: Boolean,
  dark: Boolean,
  modifier: Modifier = Modifier,
  onDragCheckedChange: ((Boolean) -> Unit)? = onCheckedChange
) {
  KitSwitch(
    modifier = modifier,
    checked = checked,
    onCheckedChange = onCheckedChange,
    dark = dark,
    enabled = enabled,
    hapticFeedbackEnabled = LocalHapticsMode.current != HapticsMode.Off,
    onDragCheckedChange = onDragCheckedChange
  )
}

@RequiresApi(31)
@Composable
internal fun CouiKitRadioButton(
  selected: Boolean,
  enabled: Boolean = true,
  modifier: Modifier = Modifier
) {
  KitRadioButton(
    modifier = modifier,
    selected = selected,
    enabled = enabled
  )
}

@RequiresApi(31)
@Composable
internal fun CouiKitCheckbox(
  checked: Boolean,
  enabled: Boolean,
  modifier: Modifier = Modifier
) {
  KitCheckbox(
    modifier = modifier,
    checked = checked,
    enabled = enabled
  )
}

// The kit reads Compose haptics for scrubbing, but calls View directly for its switch.
private object SilentHaptics : HapticFeedback {
  override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) = Unit
}

@Composable
private fun WithKitHaptics(content: @Composable () -> Unit) {
  val feedback = if (LocalHapticsMode.current == HapticsMode.Off) SilentHaptics else LocalHapticFeedback.current
  CompositionLocalProvider(LocalHapticFeedback provides feedback, content = content)
}

@RequiresApi(31)
@Composable
internal fun CouiKitSegmentedControl(
  options: List<String>,
  selectedIndex: Int,
  onSelect: (Int) -> Unit,
  dark: Boolean,
  modifier: Modifier = Modifier
) {
  if (selectedIndex !in options.indices) return
  WithKitHaptics {
    KitSegmentedControl(
      modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
      labels = options,
      selectedIndex = selectedIndex,
      onSelected = { idx -> if (idx != selectedIndex) onSelect(idx) },
      // Moving across a reporting period must not start an intermediate range request.
      commitOnRelease = true,
      dark = dark
    )
  }
}

@RequiresApi(34)
@Composable
internal fun CouiKitChipTabRow(
  options: List<String>,
  selectedIndex: Int,
  onSelect: (Int) -> Unit,
  coui: CouiColors,
  modifier: Modifier = Modifier
): Boolean {
  if (options.isEmpty()) return true
  if (LocalView.current.display == null) return false
  val safeIndex = selectedIndex.coerceIn(0, options.lastIndex)
  val items = remember(options) {
    options.mapIndexed { index, label -> CouiChipTabItem(key = index, label = label) }
  }
  val rendererResult = remember(options.size) {
    runCatching { List(options.size) { CouiFloatingRenderer.standalone() } }
  }
  val renderers = rendererResult.getOrNull() ?: return false
  // When placed inside Scaffold.topBar's pinned sub-header (ProvideCouiBackdrop scope),
  // omit explicit backdrop so KitChipTabRow samples the live sibling scrolling body backdrop.
  if (LocalCouiInTopAppBar.current) {
    KitChipTabRow(
      modifier = modifier
        .fillMaxWidth()
        .padding(vertical = 8.dp),
      items = items,
      selectedKey = safeIndex,
      onSelectedKeyChange = { key ->
        val idx = (key as? Int) ?: return@KitChipTabRow
        onSelect(idx)
      },
      dark = coui.isDark,
      renderers = renderers
    )
    return true
  }
  CouiKitLocalBackdropHost(
    backgroundColor = coui.pageBackground,
    modifier = modifier
      .fillMaxWidth()
      .heightIn(min = 50.dp),
    contentAlignment = Alignment.Center
  ) { backdrop ->
    KitChipTabRow(
      modifier = Modifier
        .fillMaxWidth()
        .padding(vertical = 8.dp),
      items = items,
      selectedKey = safeIndex,
      onSelectedKeyChange = { key ->
        val idx = (key as? Int) ?: return@KitChipTabRow
        onSelect(idx)
      },
      backdrop = backdrop,
      dark = coui.isDark,
      renderers = renderers
    )
  }
  return true
}

@RequiresApi(34)
@Composable
internal fun CouiKitTopBarOrbButton(
  icon: Int,
  contentDescription: String,
  onClick: () -> Unit,
  coui: CouiColors,
  enabled: Boolean = true,
  modifier: Modifier = Modifier
): Boolean {
  val renderer = remember { runCatching { CouiFloatingRenderer.standalone() }.getOrNull() } ?: return false
  val style = couiDemoToolbarStyle(coui)
  KitTopAppBarButton(
    modifier = modifier,
    onClick = onClick,
    enabled = enabled,
    text = false,
    renderer = renderer,
    style = style,
    themeTint = Color.Transparent
  ) {
    Icon(
      painter = painterResource(icon),
      contentDescription = contentDescription,
      modifier = Modifier.size(20.dp),
      tint = if (enabled) coui.labelPrimary else coui.labelTertiary
    )
  }
  return true
}

@RequiresApi(34)
@Composable
internal fun CouiKitHeaderCapsuleButton(
  label: String,
  onClick: () -> Unit,
  coui: CouiColors,
  active: Boolean,
  leadingIcon: Int?,
  trailingIcon: Int?,
  modifier: Modifier = Modifier
): Boolean {
  val inToolbarSurface = LocalCouiInToolbarSurface.current
  val explicitBackdrop = if (inToolbarSurface) null else (LocalCouiHeaderBackdrop.current as? CouiBackdrop)
  if (!inToolbarSurface && explicitBackdrop == null) return false
  val renderer = remember { runCatching { CouiFloatingRenderer.standalone() }.getOrNull() } ?: return false
  val style = couiDemoToolbarStyle(coui)
  val fg = if (active) coui.primaryText else coui.labelPrimary
  val iconFg = if (active) coui.primaryText else coui.labelSecondary
  val inner: @Composable RowScope.() -> Unit = {
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(5.dp),
      modifier = Modifier.padding(horizontal = 4.dp)
    ) {
      if (leadingIcon != null) {
        Icon(
          painter = painterResource(leadingIcon),
          contentDescription = null,
          tint = iconFg,
          modifier = Modifier.size(16.dp)
        )
      }
      Text(
        text = label,
        style = MaterialTheme.typography.labelLarge.copy(
          fontSize = 14.sp,
          fontWeight = FontWeight.Medium
        ),
        color = fg,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
      if (trailingIcon != null) {
        Icon(
          painter = painterResource(trailingIcon),
          contentDescription = null,
          tint = iconFg,
          modifier = Modifier.size(14.dp)
        )
      }
    }
  }
  if (explicitBackdrop != null) {
    KitTopAppBarButton(
      modifier = modifier,
      onClick = onClick,
      text = true,
      backdrop = explicitBackdrop,
      renderer = renderer,
      style = style,
      themeTint = Color.Transparent,
      content = inner
    )
  } else {
    KitTopAppBarButton(
      modifier = modifier,
      onClick = onClick,
      text = true,
      renderer = renderer,
      style = style,
      themeTint = Color.Transparent,
      content = inner
    )
  }
  return true
}

/**
 * Floating COUI 17 `SearchBar` (with metaball splitting cancel capsule on API 34+).
 * When placed in `Scaffold.topBar`'s pinned sub-header, samples the live scrolling body backdrop.
 */
@Composable
internal fun CouiKitSearchBar(
  query: String,
  onQueryChange: (String) -> Unit,
  placeholder: String,
  coui: CouiColors,
  shadowProgress: Float = 0f,
  modifier: Modifier = Modifier
) {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
  CouiKitSearchBarImpl(query, onQueryChange, placeholder, coui, shadowProgress, modifier)
}

@RequiresApi(31)
@Composable
private fun CouiKitSearchBarImpl(
  query: String,
  onQueryChange: (String) -> Unit,
  placeholder: String,
  coui: CouiColors,
  shadowProgress: Float,
  modifier: Modifier
) {
  var expanded by rememberSaveable { mutableStateOf(false) }
  val searchState = rememberCouiSearchBarState(expanded)
  val keyboard = LocalSoftwareKeyboardController.current
  BackHandler(enabled = expanded) {
    expanded = false
    if (query.isNotEmpty()) onQueryChange("")
    keyboard?.hide()
  }
  if (LocalCouiInTopAppBar.current) {
    KitSearchBar(
      modifier = modifier
        .fillMaxWidth()
        .padding(top = 2.dp, bottom = 6.dp),
      state = searchState,
      query = query,
      onQueryChange = onQueryChange,
      onExpandedChange = { next ->
        expanded = next
        if (!next) {
          onQueryChange("")
          keyboard?.hide()
        }
      },
      placeholder = placeholder,
      cancelText = "取消",
      clearDescription = "清空",
      dark = coui.isDark,
      onSearch = { keyboard?.hide() },
      shadowProgress = shadowProgress,
      themeTint = Color.Transparent
    )
  } else {
    CouiKitLocalBackdropHost(
      backgroundColor = coui.pageBackground,
      modifier = modifier.fillMaxWidth()
    ) { backdrop ->
      KitSearchBar(
        modifier = Modifier
          .fillMaxWidth()
          .padding(top = 2.dp, bottom = 6.dp),
        state = searchState,
        query = query,
        onQueryChange = onQueryChange,
        onExpandedChange = { next ->
          expanded = next
          if (!next) {
            onQueryChange("")
            keyboard?.hide()
          }
        },
        placeholder = placeholder,
        cancelText = "取消",
        clearDescription = "清空",
        dark = coui.isDark,
        backdrop = backdrop,
        onSearch = { keyboard?.hide() },
        shadowProgress = shadowProgress,
        themeTint = Color.Transparent
      )
    }
  }
}

/** COUI 17 frosted popup menu (`com.itos.coui.menu.Menu`) with selection checkmark. */
@RequiresApi(31)
@Composable
internal fun <T> CouiKitMenu(
  expanded: Boolean,
  onDismissRequest: () -> Unit,
  options: List<Pair<T, String>>,
  selected: T?,
  onSelect: (T) -> Unit,
  coui: CouiColors,
  modifier: Modifier = Modifier,
  disableBackdrop: Boolean = false
) {
  val items = remember(options, selected) {
    options.map { (value, label) ->
      CouiMenuItem(value = value, text = label, selected = value == selected)
    }
  }
  val style = CouiMenuDefaults.style(dark = coui.isDark, themeTint = Color.Transparent)
  val menu: @Composable () -> Unit = {
    KitMenu(
      modifier = modifier,
      expanded = expanded,
      onDismissRequest = onDismissRequest,
      items = items,
      onItemClick = { item ->
        onDismissRequest()
        onSelect(item.value)
      },
      showSelectionCheckmark = true,
      style = style,
      offset = DpOffset(0.dp, 4.dp)
    )
  }
  WithKitHaptics {
    if (disableBackdrop) ProvideCouiMenuBackdrop(backdrop = null, content = menu)
    else menu()
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitDetailBar(
  title: String,
  subtitle: String?,
  barBg: Color,
  coui: CouiColors,
  fullBleedTop: Boolean,
  isScrolled: Boolean,
  onBack: (() -> Unit)?,
  onHome: (() -> Unit)?,
  actions: @Composable RowScope.() -> Unit,
  modifier: Modifier = Modifier
) {
  CouiKitLocalBackdropHost(
    backgroundColor = barBg,
    modifier = modifier.fillMaxWidth()
  ) { backdrop ->
    Column(Modifier.fillMaxWidth()) {
      KitTopAppBarSurface(
        modifier = Modifier.fillMaxWidth(),
        backdrop = backdrop,
        referenceBlurRadius = CouiTopAppBarDefaults.referenceBlurRadius,
        bottomExtension = 0.dp,
        gradientSpeed = 3f,
        gradientColor = barBg,
        dark = coui.isDark,
        useCouiBlur = true
      ) {
        ProvideCouiBackdrop(backdrop) {
          CompositionLocalProvider(
            LocalCouiInTopAppBar provides true,
            LocalCouiInToolbarSurface provides true
          ) {
            Box(if (fullBleedTop) Modifier.statusBarsPadding() else Modifier) {
              CouiDetailContent(title, subtitle, coui, onBack, onHome, actions)
            }
          }
        }
      }
      if (isScrolled) {
        KitDivider(startIndent = 0.dp, endIndent = 0.dp, color = coui.hairlineDivider)
      }
    }
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitFormField(
  value: String,
  onValueChange: (String) -> Unit,
  label: String,
  enabled: Boolean,
  readOnly: Boolean,
  singleLine: Boolean,
  isPassword: Boolean,
  supportingText: String?,
  errorText: String?,
  placeholder: String?,
  keyboardType: KeyboardType,
  clearable: Boolean,
  coui: CouiColors,
  onClearButton: @Composable () -> Unit,
  modifier: Modifier = Modifier
) {
  val isSearch = label.isBlank() && singleLine && !isPassword
  val shape = if (isSearch) CouiCapsuleShape else CouiShape(16.dp, 2.5f)
  val bg = when {
    isSearch -> if (coui.isDark) Color(0xFF232325) else Color(0xFFF5F6F7)
    enabled -> coui.container4
    else -> coui.container4.copy(alpha = 0.5f)
  }
  Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    if (label.isNotBlank()) {
      Text(
        text = label,
        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
        color = if (errorText != null) coui.error else coui.labelSecondary
      )
    }
    Box(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = 48.dp)
        .clip(shape)
        .background(bg, shape),
      contentAlignment = Alignment.CenterStart
    ) {
      KitTextField(
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics {
          if (label.isNotBlank()) contentDescription = label
          else if (!placeholder.isNullOrBlank()) contentDescription = placeholder
          if (!errorText.isNullOrBlank()) error(errorText)
        },
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        readOnly = readOnly,
        minLines = 1,
        maxLines = if (singleLine) 1 else 6,
        keyboardOptions = KeyboardOptions(
          keyboardType = if (isPassword) KeyboardType.Password else keyboardType,
          autoCorrectEnabled = if (isPassword) false else null
        ),
        visualTransformation = if (isPassword) PasswordVisualTransformation() else VisualTransformation.None,
        dark = coui.isDark,
        placeholder = placeholder,
        contentPadding = if (isSearch) {
          PaddingValues(horizontal = 14.dp, vertical = 9.dp)
        } else {
          PaddingValues(horizontal = 16.dp, vertical = 12.dp)
        },
        leading = if (isSearch) {
          {
            Icon(
              painter = painterResource(com.itos.coui.R.drawable.coui_search),
              contentDescription = null,
              modifier = Modifier.size(18.dp),
              tint = coui.labelSecondary
            )
          }
        } else null,
        trailing = if (clearable && enabled && !readOnly && value.isNotEmpty()) {
          { onClearButton() }
        } else null
      )
    }
    val message = errorText ?: supportingText
    if (!message.isNullOrBlank()) {
      Text(
        text = message,
        style = MaterialTheme.typography.bodySmall,
        color = if (errorText != null) coui.error else coui.labelSecondary
      )
    }
  }
}

@RequiresApi(31)
@Composable
internal fun CouiKitDialog(
  onDismissRequest: () -> Unit,
  title: String?,
  subtitle: String?,
  confirmText: String?,
  onConfirm: (() -> Unit)?,
  dismissText: String?,
  coui: CouiColors,
  body: @Composable ColumnScope.() -> Unit,
  modifier: Modifier = Modifier
): Boolean {
  val actions = buildList {
    if (!dismissText.isNullOrBlank()) {
      add(
        CouiDialogAction(
          text = dismissText,
          onClick = onDismissRequest,
          enabled = true,
          style = CouiDialogActionStyle.Secondary
        )
      )
    }
    if (!confirmText.isNullOrBlank()) {
      add(
        CouiDialogAction(
          text = confirmText,
          onClick = { onConfirm?.invoke() },
          enabled = onConfirm != null,
          style = CouiDialogActionStyle.Primary,
          colors = CouiDialogDefaults.primaryActionColors(coui.primary).copy(content = coui.onPrimary)
        )
      )
    }
  }
  if (actions.isEmpty()) return false
  val windowBackdrop = rememberCouiWindowBackdrop()
  val material = if (CouiDialogDefaults.isMaterialSupported() && windowBackdrop != null) {
    CouiDialogDefaults.material(coui.isDark)
  } else null
  val placement = if (LocalPaneCount.current > 1) CouiDialogPlacement.Center else CouiDialogPlacement.Bottom
  KitDialog(
    modifier = modifier,
    onDismissRequest = onDismissRequest,
    actionRows = listOf(actions),
    dark = coui.isDark,
    title = title?.takeIf { it.isNotBlank() },
    message = subtitle?.takeIf { it.isNotBlank() },
    placement = placement,
    material = material,
    backdrop = if (material != null) windowBackdrop else null,
    themeTint = Color.Transparent,
    properties = DialogProperties(usePlatformDefaultWidth = false),
    content = {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .padding(horizontal = 20.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = body
      )
    }
  )
  return true
}

/** Jiran's range editor combines the kit calendar with two independent hour menus. */
@RequiresApi(31)
@Composable
internal fun CouiKitDateTimeRangeDialog(
  today: LocalDate,
  zoneLabel: String,
  initialStartDate: LocalDate,
  initialEndDate: LocalDate,
  initialStartHour: Int,
  initialEndHour: Int,
  coui: CouiColors,
  onDismiss: () -> Unit,
  onConfirm: (LocalDate, LocalDate, Int, Int) -> Unit
) {
  var from by rememberSaveable { mutableStateOf(initialStartDate) }
  var to by rememberSaveable { mutableStateOf(initialEndDate.coerceAtLeast(initialStartDate)) }
  var startHour by rememberSaveable { mutableIntStateOf(initialStartHour.coerceIn(0, 23)) }
  var endHour by rememberSaveable { mutableIntStateOf(initialEndHour.coerceIn(0, 23)) }
  var editingEnd by rememberSaveable { mutableIntStateOf(0) }
  val valid = from < to || (from == to && startHour <= endHour)
  val hourOptions = remember { (0..23).map { it to "%02d:00".format(it) } }
  val activeDate = if (editingEnd == 0) from else to
  val minDate = remember { LocalDate.of(2020, 1, 1) }
  val maxDate = remember(today) { today.plusYears(1) }

  CouiKitDialog(
    onDismissRequest = onDismiss,
    title = "自定义范围",
    subtitle = "报告时区 · $zoneLabel",
    confirmText = "应用",
    onConfirm = if (valid) { { onConfirm(from, to, startHour, endHour) } } else null,
    dismissText = "取消",
    coui = coui,
    body = {
      val presets = remember(today) {
        listOf("今日" to today, "近 7 日" to today.minusDays(6), "本月" to today.withDayOfMonth(1))
      }
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        presets.forEach { (label, date) ->
          val active = from == date && to == today && startHour == 0 && endHour == 23
          CouiChipTab(
            text = label,
            selected = active,
            coui = coui,
            onClick = {
              from = date
              to = today
              startHour = 0
              endHour = 23
            }
          )
        }
      }
      Spacer(Modifier.height(2.dp))
      CouiComponents.OptionGroup(
        options = listOf("开始日期", "结束日期"),
        selectedIndex = editingEnd,
        onSelect = { editingEnd = it },
        modifier = Modifier.fillMaxWidth(),
        scrollable = false
      )
      Text(
        text = if (editingEnd == 0) "开始日期 $from" else "结束日期 $to",
        color = coui.labelPrimary,
        style = MaterialTheme.typography.titleMedium
      )
      val pickDate: (LocalDate) -> Unit = { picked ->
        if (editingEnd == 0) {
          from = picked
          if (to < picked) to = picked
        } else {
          to = picked
        }
      }
      BoxWithConstraints(Modifier.fillMaxWidth()) {
        val date = activeDate.coerceIn(minDate, maxDate)
        // The kit's month wheel calls View.performHapticFeedback directly. Menus respect WithKitHaptics.
        val allowWheel = LocalHapticsMode.current != HapticsMode.Off && motionEnabled()
        if (allowWheel && canFitCalendar(maxWidth.value, LocalDensity.current.fontScale)) {
          KitCalendarPicker(
            modifier = Modifier.fillMaxWidth(),
            value = date,
            onValueChange = pickDate,
            dark = coui.isDark,
            accent = coui.primaryText,
            colors = CouiCalendarDefaults.colors(coui.isDark).copy(
              weekday = coui.labelSecondary,
              onAccent = if (coui.isDark) Color.Black else Color.White
            ),
            minDate = minDate,
            maxDate = maxDate,
            today = today
          )
        } else {
          val parts = remember(date, minDate, maxDate) { CouiDateOptions(date, minDate, maxDate) }
          Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CouiValueMenuButton(
              "${date.year} 年", date.year, parts.years.map { it to "$it 年" },
              coui, { pickDate(parts.year(it)) }, Modifier.fillMaxWidth()
            )
            CouiValueMenuButton(
              "${date.monthValue} 月", date.monthValue, parts.months.map { it to "$it 月" },
              coui, { pickDate(parts.month(it)) }, Modifier.fillMaxWidth()
            )
            CouiValueMenuButton(
              "${date.dayOfMonth} 日", date.dayOfMonth, parts.days.map { it to "$it 日" },
              coui, { pickDate(parts.day(it)) }, Modifier.fillMaxWidth()
            )
          }
        }
      }
      BoxWithConstraints(Modifier.fillMaxWidth()) {
        val stack = maxWidth < 260.dp || LocalDensity.current.fontScale > 1.2f
        val width = if (stack) maxWidth else (maxWidth - 10.dp) / 2
        FlowRow(
          horizontalArrangement = Arrangement.spacedBy(10.dp),
          verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          CouiValueMenuButton(
            label = "开始 %02d:00".format(startHour),
            selected = startHour,
            options = hourOptions,
            coui = coui,
            onSelect = { startHour = it },
            modifier = Modifier.width(width)
          )
          CouiValueMenuButton(
            label = "结束 %02d:00".format(endHour),
            selected = endHour,
            options = hourOptions,
            coui = coui,
            onSelect = { endHour = it },
            modifier = Modifier.width(width)
          )
        }
      }
      Text(
        text = if (valid) "$from 至 $to · 含结束小时" else "请选择有效的起止时间",
        style = MaterialTheme.typography.bodySmall,
        color = if (valid) coui.labelSecondary else coui.error,
        modifier = Modifier.padding(top = 2.dp, bottom = 4.dp)
      )
    }
  )
}

@RequiresApi(31)
@Composable
private fun CouiValueMenuButton(
  label: String,
  selected: Int,
  options: List<Pair<Int, String>>,
  coui: CouiColors,
  onSelect: (Int) -> Unit,
  modifier: Modifier = Modifier
) {
  var open by rememberSaveable { mutableStateOf(false) }
  Box(modifier = modifier) {
    ActionButton(label, onClick = { open = true }, variant = ActionStyle.Subtle, filledWidth = true)
    // Inside a Dialog window, disable cross-window backdrop reuse (COUI-Kit contract).
    CouiKitMenu(
      expanded = open,
      onDismissRequest = { open = false },
      options = options,
      selected = selected,
      onSelect = onSelect,
      coui = coui,
      modifier = Modifier.heightIn(max = 280.dp),
      disableBackdrop = true
    )
  }
}

@RequiresApi(33)
@Composable
internal fun CouiKitProgressBar(
  fraction: Float,
  coui: CouiColors,
  modifier: Modifier = Modifier,
  color: Color = coui.primary,
  thickness: Dp = 6.dp
) {
  KitProgressBar(
    modifier = modifier.fillMaxWidth(),
    progress = fraction.coerceIn(0f, 1f),
    playing = false,
    dark = coui.isDark,
    thickness = thickness,
    color = color,
    trackColor = coui.container8
  )
}

@RequiresApi(31)
internal fun couiKitCardShape() = CouiPageDefaults.shape
