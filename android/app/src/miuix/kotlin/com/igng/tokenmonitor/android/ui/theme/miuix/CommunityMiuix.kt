package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.annotation.Keep
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.LocalOverscrollFactory
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.ThemePages
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import top.yukonga.miuix.kmp.basic.BasicComponent
import top.yukonga.miuix.kmp.basic.Button
import top.yukonga.miuix.kmp.basic.ButtonDefaults
import top.yukonga.miuix.kmp.basic.Card
import top.yukonga.miuix.kmp.basic.CardDefaults
import top.yukonga.miuix.kmp.basic.Checkbox
import top.yukonga.miuix.kmp.basic.CheckboxDefaults
import top.yukonga.miuix.kmp.basic.Icon
import top.yukonga.miuix.kmp.basic.InfiniteProgressIndicator
import top.yukonga.miuix.kmp.basic.LinearProgressIndicator
import top.yukonga.miuix.kmp.basic.NavigationBar
import top.yukonga.miuix.kmp.basic.ProgressIndicatorDefaults
import top.yukonga.miuix.kmp.basic.RadioButton
import top.yukonga.miuix.kmp.basic.SmallTopAppBar
import top.yukonga.miuix.kmp.basic.Switch
import top.yukonga.miuix.kmp.basic.SwitchDefaults
import top.yukonga.miuix.kmp.basic.TabRowDefaults
import top.yukonga.miuix.kmp.basic.TabRowWithContour
import top.yukonga.miuix.kmp.basic.Text
import top.yukonga.miuix.kmp.basic.TextField
import top.yukonga.miuix.kmp.basic.TextFieldDefaults
import top.yukonga.miuix.kmp.glass.GlassTabRow
import top.yukonga.miuix.kmp.glass.GlassTabRowDefaults
import top.yukonga.miuix.kmp.preference.ArrowPreference
import top.yukonga.miuix.kmp.preference.RadioButtonLocation
import top.yukonga.miuix.kmp.preference.RadioButtonPreference
import top.yukonga.miuix.kmp.theme.LocalContentColor as KitContentColor
import top.yukonga.miuix.kmp.theme.MiuixTheme
import top.yukonga.miuix.kmp.theme.darkColorScheme
import top.yukonga.miuix.kmp.theme.defaultTextStyles
import top.yukonga.miuix.kmp.theme.lightColorScheme

/** Loaded only when the build includes the toolkit and its service descriptor together. */
@Keep
internal class CommunityMiuix : MiuixComponents() {
  override val pages: ThemePages = MiuixPages

  // Resolve the real kit before the style can be listed, including on a widget cold start.
  private val lightColors = lightColorScheme()
  private val darkColors = darkColorScheme()

  @Composable
  override fun Provide(scheme: ColorScheme, dark: Boolean, motion: Boolean, content: @Composable () -> Unit) {
    val colors = remember(scheme, dark) {
      (if (dark) darkColors else lightColors).copy(
        primary = scheme.primary, onPrimary = scheme.onPrimary,
        primaryVariant = scheme.primary, onPrimaryVariant = scheme.onPrimary,
        primaryContainer = scheme.primaryContainer, onPrimaryContainer = scheme.onPrimaryContainer,
        secondaryVariant = scheme.surfaceContainerHighest, onSecondaryVariant = scheme.onSurface,
        secondaryContainer = scheme.surfaceContainer, onSecondaryContainer = scheme.onSurfaceVariant,
        background = scheme.surface, onBackground = scheme.onSurface,
        onBackgroundVariant = scheme.onSurfaceVariant,
        surface = scheme.surface, onSurface = scheme.onSurface,
        onSurfaceVariantActions = scheme.onSurfaceVariant,
        onSurfaceSecondary = scheme.onSurfaceVariant, onSurfaceVariantSummary = scheme.onSurfaceVariant,
        surfaceContainer = scheme.surfaceContainerLow, onSurfaceContainer = scheme.onSurface,
        surfaceContainerHighest = scheme.surfaceContainerHigh, onSurfaceContainerHighest = scheme.onSurface,
        onSurfaceContainerVariant = scheme.onSurfaceVariant, dividerLine = scheme.outlineVariant,
        outline = scheme.outline,
        error = scheme.error, onError = scheme.onError
      )
    }
    val type = MaterialTheme.typography
    val text = remember(type) {
      defaultTextStyles(
        main = type.bodyLarge, body1 = type.bodyLarge, body2 = type.bodyMedium,
        button = type.titleMedium, title1 = type.headlineLarge, title2 = type.headlineMedium,
        title3 = type.titleLarge, title4 = type.titleLarge, headline1 = type.titleMedium, subtitle = type.titleSmall,
        footnote1 = type.bodySmall, footnote2 = type.labelSmall
      )
    }
    MiuixTheme(colors = colors, textStyles = text) {
      CompositionLocalProvider(
        LocalContentColor provides scheme.onSurface,
        KitContentColor provides scheme.onSurface,
        LocalOverscrollFactory provides if (motion) LocalOverscrollFactory.current else null,
        content = content
      )
    }
  }

  @Composable
  override fun NavigationSurface(content: @Composable RowScope.() -> Unit) {
    NavigationBar(color = MiuixTheme.colorScheme.surfaceContainer, showDivider = false,
      defaultWindowInsetsPadding = false, content = content)
  }

  @Composable
  override fun CompactNavigation(
    route: String?, showBar: Boolean, select: (Destination) -> Unit, content: @Composable () -> Unit
  ) {
    MiuixCompactFrame(this, route, showBar, select, content)
  }

  @Composable
  override fun RailSurface(
    route: String?, select: (Destination) -> Unit, expanded: Boolean, content: @Composable ColumnScope.() -> Unit
  ) = MiuixSideBar(route, select, expanded, content)

  @Composable
  override fun Messages(host: SnackbarHostState) = MiuixMessageHost(host)

  @Composable
  override fun DetailBar(
    title: String, modifier: Modifier, onBack: (() -> Unit)?, onHome: (() -> Unit)?,
    scrolled: () -> Boolean, subtitle: String?, actions: @Composable RowScope.() -> Unit
  ) {
    val colors = MaterialTheme.colorScheme
    BoxWithConstraints(modifier.fillMaxWidth()) {
      if (maxWidth < 320.dp || LocalDensity.current.fontScale > 1.25f || !subtitle.isNullOrBlank()) {
        // The kit centers the title in a single 50dp slot. Let our stacked MIUIX bar
        // measure multiple lines without clipping the back or home actions.
        super.DetailBar(title, Modifier, onBack, onHome, scrolled, subtitle, actions)
      } else {
        val actionWidth = maxWidth * .4f
        SmallTopAppBar(
          title, modifier = Modifier.semantics { heading() }, defaultWindowInsetsPadding = false,
          titlePadding = 6.dp, navigationIconPadding = 6.dp, actionIconPadding = 6.dp,
          color = if (scrolled()) colors.surfaceContainerLow else colors.surface,
          navigationIcon = {
            if (onBack != null) IconAction(Symbols.Back, stringResource(R.string.back), onBack)
          },
          actions = {
            Row(Modifier.widthIn(max = actionWidth).horizontalScroll(rememberScrollState()), content = actions)
            if (onHome != null) IconAction(Symbols.Home, stringResource(R.string.back_overview), onHome)
          }
        )
      }
    }
  }

  @Composable
  override fun SettingRow(
    primary: String, secondary: String?, leading: @Composable (() -> Unit)?, disclosure: Boolean, padding: Dp
  ) {
    val margin = PaddingValues(horizontal = padding, vertical = 13.dp)
    val summary = secondary?.takeIf { it.isNotBlank() }
    // DataRow owns the single click, long press and focus target.
    if (disclosure) {
      ArrowPreference(title = primary, summary = summary, startAction = leading, insideMargin = margin)
    } else {
      BasicComponent(title = primary, summary = summary, startAction = leading, insideMargin = margin)
    }
  }

  @Composable
  override fun RadioRow(
    selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier,
    description: String?, leading: @Composable (() -> Unit)?
  ) {
    if (!motionEnabled()) {
      super.RadioRow(selected, onSelect, label, modifier, description, leading)
      return
    }
    val interaction = remember { MutableInteractionSource() }
    val shape = MaterialTheme.shapes.medium
    RadioButtonPreference(
      title = label, summary = description, selected = selected, startAction = leading,
      modifier = modifier.fillMaxWidth().clip(shape).focusOutline(interaction, shape)
        .selectable(selected, interactionSource = interaction, role = Role.RadioButton, onClick = onSelect),
      onClick = null, radioButtonLocation = RadioButtonLocation.End,
      insideMargin = PaddingValues(horizontal = 12.dp, vertical = 10.dp)
    )
  }

  @Composable
  override fun RadioMark(selected: Boolean) {
    key(if (motionEnabled()) null else selected) {
      RadioButton(selected, onClick = null, modifier = Modifier.clearAndSetSemantics { })
    }
  }

  @Composable
  override fun SelectionCheck(checked: Boolean, modifier: Modifier, enabled: Boolean) {
    key(if (motionEnabled()) null else checked) {
      Checkbox(
        state = ToggleableState(checked), onClick = null, modifier = modifier, enabled = enabled,
        colors = CheckboxDefaults.checkboxColors(uncheckedBackgroundColor = MaterialTheme.colorScheme.surfaceContainerHighest)
      )
    }
  }

  @Composable
  override fun OptionGroup(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier, scrollable: Boolean
  ) {
    if (!useKitTabs(options, selectedIndex)) {
      super.OptionGroup(options, selectedIndex, onSelect, modifier, scrollable)
      return
    }
    KitTabs(options, selectedIndex, onSelect, modifier, section = false)
  }

  @Composable
  override fun SectionTabs(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier,
    contentPadding: Dp, showTrack: Boolean
  ) {
    val inset = maxOf(16.dp, contentPadding)
    if (!useKitTabs(options, selectedIndex)) {
      super.SectionTabs(options, selectedIndex, onSelect, modifier, inset, showTrack)
      return
    }
    KitTabs(options, selectedIndex, onSelect, modifier.padding(horizontal = inset), section = showTrack)
  }

  // Both kit strips always animate and coerce a missing selection to the first item.
  // A date outside the quick presets must leave all of them unselected.
  @Composable
  private fun useKitTabs(options: List<String>, index: Int) =
    motionEnabled() && index in options.indices && LocalDensity.current.fontScale <= 1.25f

  @Composable
  private fun KitTabs(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier, section: Boolean
  ) {
    val measure = rememberTextMeasurer()
    val density = LocalDensity.current
    val label = MiuixTheme.textStyles.body2
    val width = remember(options, measure, density, label) {
      val bold = label.copy(fontWeight = FontWeight.Bold)
      with(density) { options.maxOf { measure.measure(it, bold, softWrap = false).size.width }.toDp() }
    }
    val colors = MiuixTheme.colorScheme
    val choose: (Int) -> Unit = { if (it != selectedIndex) onSelect(it) }
    BoxWithConstraints(modifier.fillMaxWidth()) {
      val gap = 6.dp
      val pillWidth = maxOf(TouchMin, width + GlassTabRowDefaults.TabPaddingHorizontal * 2)
      if (section && pillWidth * options.size + gap * (options.size - 1) <= maxWidth) {
        GlassTabRow(
          tabs = options, selectedIndex = selectedIndex, onSelect = choose, backdrop = null,
          height = TouchMin, tabGap = gap, shadow = null
        )
      } else {
        // The kit centres the current item even when the selected tab is off screen.
        TabRowWithContour(
          tabs = options, selectedTabIndex = selectedIndex, onTabSelected = choose,
          colors = TabRowDefaults.tabRowColors(
            backgroundColor = colors.surfaceContainerHighest, contentColor = colors.onSurfaceVariantSummary,
            selectedBackgroundColor = colors.surfaceContainer, selectedContentColor = colors.primary
          ),
          minWidth = maxOf(TouchMin, width + 16.dp), height = TouchMin + 10.dp,
          cornerRadius = TouchMin / 2, itemSpacing = 2.dp, indication = LocalIndication.current
        )
      }
    }
  }

  @Composable
  override fun Busy(modifier: Modifier, size: Dp, strokeWidth: Dp, color: Color) {
    if (!motionEnabled()) {
      Icon(painterResource(Symbols.ArrowSync), "正在加载", modifier.size(size), tint = color)
    } else {
      InfiniteProgressIndicator(
        modifier = modifier.semantics { progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate },
        color = color, size = size, strokeWidth = strokeWidth, orbitingDotSize = minOf(2.dp, size / 10)
      )
    }
  }

  @Composable
  override fun Meter(fraction: Float, modifier: Modifier) {
    val colors = MaterialTheme.colorScheme
    ColoredMeter(fraction, colors.primary, modifier, colors.surfaceContainerHighest)
  }

  @Composable
  override fun ColoredMeter(fraction: Float, color: Color, modifier: Modifier, trackColor: Color) {
    if (!fraction.isFinite()) {
      Busy(modifier, 20.dp, 2.dp, color)
      return
    }
    LinearProgressIndicator(
      modifier = modifier, progress = fraction.coerceIn(0f, 1f), height = 7.dp,
      colors = ProgressIndicatorDefaults.progressIndicatorColors(foregroundColor = color, backgroundColor = trackColor)
    )
  }

  @Composable
  override fun FormField(
    value: String, onValueChange: (String) -> Unit, label: String, modifier: Modifier,
    enabled: Boolean, readOnly: Boolean, singleLine: Boolean, isPassword: Boolean,
    supportingText: String?, errorText: String?, placeholder: String?, keyboardType: KeyboardType, clearable: Boolean
  ) {
    val scheme = MaterialTheme.colorScheme
    val hint = errorText ?: supportingText
    val secondary = if (errorText != null) scheme.error else scheme.onSurfaceVariant
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(5.dp)) {
      if (label.isNotBlank()) Text(label, Modifier.padding(horizontal = 4.dp),
        style = MaterialTheme.typography.labelMedium, color = secondary)
      TextField(
        value = value, onValueChange = onValueChange, label = placeholder.orEmpty(), useLabelAsPlaceholder = true,
        modifier = Modifier.fillMaxWidth().heightIn(min = TouchMin).semantics {
          if (label.isNotBlank()) contentDescription = label
          if (errorText != null) error(errorText)
        },
        enabled = enabled, readOnly = readOnly, singleLine = singleLine,
        textStyle = MaterialTheme.typography.bodyLarge.copy(color = if (enabled) scheme.onSurface else scheme.onSurfaceVariant),
        colors = TextFieldDefaults.textFieldColors(borderColor = if (errorText != null) scheme.error else scheme.primary),
        keyboardOptions = KeyboardOptions(
          keyboardType = if (isPassword) KeyboardType.Password else keyboardType,
          autoCorrectEnabled = if (isPassword) false else null
        ),
        visualTransformation = if (isPassword) PasswordVisualTransformation() else VisualTransformation.None,
        trailingIcon = if (clearable && enabled && !readOnly && value.isNotEmpty()) {
          { IconAction(Symbols.Dismiss, "清空", { onValueChange("") }) }
        } else null
      )
      if (!hint.isNullOrBlank()) Text(hint, Modifier.padding(horizontal = 4.dp),
        style = MaterialTheme.typography.bodySmall, color = secondary)
    }
  }

  @Composable
  override fun FormDialog(
    onDismissRequest: () -> Unit, modifier: Modifier, title: String?, subtitle: String?,
    confirmText: String?, onConfirm: (() -> Unit)?, dismissText: String?, body: @Composable ColumnScope.() -> Unit
  ) = MiuixFormDialog(onDismissRequest, modifier, title, subtitle, confirmText, onConfirm, dismissText, body)

  @Composable
  override fun ActionButton(
    label: String, onClick: () -> Unit, modifier: Modifier, variant: ActionStyle, enabled: Boolean,
    filledWidth: Boolean, leadingIcon: Int?, contentDescription: String?
  ) {
    val scheme = MaterialTheme.colorScheme
    val ink = when {
      !enabled -> scheme.onSurface.copy(alpha = .38f)
      variant == ActionStyle.Filled -> scheme.onPrimary
      variant == ActionStyle.Subtle -> scheme.onSurface
      else -> scheme.primary
    }
    val fill = when (variant) {
      ActionStyle.Filled -> scheme.primary
      ActionStyle.Subtle -> scheme.surfaceContainerHighest
      else -> Color.Transparent
    }
    val interaction = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(24.dp)
    val target = modifier.then(if (filledWidth) Modifier.fillMaxWidth() else Modifier)
      .semantics { if (contentDescription != null) this.contentDescription = contentDescription }
      .then(if (variant == ActionStyle.Outline) Modifier.border(1.dp, scheme.outline, shape) else Modifier)
      .focusOutline(interaction, shape)
    Button(
      onClick = onClick, modifier = target, enabled = enabled, cornerRadius = 24.dp,
      minWidth = TouchMin, minHeight = TouchMin, interactionSource = interaction,
      colors = ButtonDefaults.buttonColors(color = fill, contentColor = ink, disabledContentColor = ink,
        disabledColor = if (variant == ActionStyle.Filled) scheme.surfaceContainerHighest else Color.Transparent),
      insideMargin = PaddingValues(horizontal = if (variant == ActionStyle.Quiet) 10.dp else 18.dp, vertical = 10.dp)
    ) {
      if (leadingIcon != null) {
        Icon(painterResource(leadingIcon), null, Modifier.size(20.dp), tint = ink)
        Spacer(Modifier.width(8.dp))
      }
      Text(label, color = ink, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
    }
  }

  @Composable
  override fun IconAction(
    icon: Int, contentDescription: String, onClick: (() -> Unit)?, modifier: Modifier,
    enabled: Boolean, tint: Color, targetSize: Dp, iconSize: Dp
  ) {
    val size = maxOf(TouchMin, targetSize)
    val active = enabled && onClick != null
    val interaction = remember { MutableInteractionSource() }
    Button(
      onClick = { onClick?.invoke() }, enabled = active, interactionSource = interaction,
      modifier = modifier.focusOutline(interaction, RoundedCornerShape(size / 2)),
      cornerRadius = size / 2, minWidth = size, minHeight = size, insideMargin = PaddingValues(0.dp),
      colors = ButtonDefaults.buttonColors(color = Color.Transparent, disabledColor = Color.Transparent)
    ) {
      Icon(painterResource(icon), contentDescription, Modifier.size(iconSize),
        tint = if (active) tint else MaterialTheme.colorScheme.onSurface.copy(alpha = .38f))
    }
  }

  @Composable
  override fun SwitchRow(
    checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier,
    enabled: Boolean, label: String, showLabel: Boolean
  ) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val motion = motionEnabled()
    val row = if (showLabel) modifier.fillMaxWidth() else modifier.semantics { contentDescription = label }
    Row(
      row.heightIn(min = TouchMin).focusOutline(interaction, MaterialTheme.shapes.medium)
        .toggleable(checked, enabled = enabled, role = Role.Switch, interactionSource = interaction,
          onValueChange = onCheckedChange),
      verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      if (showLabel) Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
      // The row owns keyboard and TalkBack actions. Keep native thumb dragging and let the
      // existing callback handle app haptics exactly once. Recreate only the animated thumb
      // when motion is disabled, leaving keyboard focus on the stable row.
      CompositionLocalProvider(LocalHapticFeedback provides silentFeedback) {
        key(if (motion) null else checked) {
          Switch(
            checked = checked, onCheckedChange = onCheckedChange, enabled = enabled,
            modifier = Modifier.focusProperties { canFocus = false }.clearAndSetSemantics { },
            colors = SwitchDefaults.switchColors(checkedThumbColor = colors.onPrimary,
              checkedTrackColor = colors.primary, uncheckedTrackColor = colors.outline,
              uncheckedThumbColor = colors.surfaceContainerLow)
          )
        }
      }
    }
  }

  @Composable
  override fun AppCard(
    modifier: Modifier, onClick: (() -> Unit)?, shape: Shape, contentPadding: Dp, filled: Boolean,
    content: @Composable ColumnScope.() -> Unit
  ) {
    val scheme = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val rounded = if (shape == GroupShapes.cardCorner) MaterialTheme.shapes.large else shape
    // Let Card draw its continuous corners. Custom outlines still need the caller's clip.
    val radius = when (rounded) {
      MaterialTheme.shapes.large -> 20.dp
      MaterialTheme.shapes.extraLarge -> 28.dp
      else -> null
    }
    val target = when {
      onClick != null -> modifier.heightIn(min = TouchMin).clip(rounded).focusOutline(interaction, rounded)
        .clickable(interaction, LocalIndication.current, role = Role.Button, onClick = onClick)
      radius == null -> modifier.clip(rounded)
      else -> modifier
    }
    Card(
      modifier = target.fillMaxWidth(), cornerRadius = radius ?: 0.dp, insideMargin = PaddingValues(contentPadding),
      colors = CardDefaults.defaultColors(
        color = if (filled) scheme.surfaceContainerLow else Color.Transparent, contentColor = scheme.onSurface
      ),
      content = { CompositionLocalProvider(LocalMiuixCard provides true) { content() } }
    )
  }
}

internal val silentFeedback = object : HapticFeedback {
  override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) = Unit
}
