package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.DisclosureChevron
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.theme.LocalDarkTheme
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * OPPO ColorOS 17 (COUI 17) component renderer overriding every control hook in
 * [MaterialComponents]. All geometries, color tokens, and spring curves follow the
 * calibrated ColorOS 17 design specification.
 */
internal object CouiComponents : MaterialComponents() {

  @Composable
  private fun couiColors(): CouiColors {
    val current = LocalCouiColors.current
    if (current != null) return current
    val dark = LocalDarkTheme.current
    val scheme = MaterialTheme.colorScheme
    return remember(dark, scheme) {
      if (dark) CouiColors(
        isDark = true,
        primary = scheme.primary,
        onPrimary = scheme.onPrimary,
        primaryText = scheme.primary,
        primaryContainer = scheme.primaryContainer,
        onPrimaryContainer = scheme.onPrimaryContainer,
        secondaryTint = scheme.primary.copy(alpha = 0.25f),
        primaryDisabled = scheme.primary.copy(alpha = 0.30f),
        focusOutline = scheme.primary.copy(alpha = 0.40f),
        pageBackground = Color.Black,
        cardBackground = Color(0xFF1A1A1A),
        cardPressed = Color(0x33FFFFFF),
        surfacePanel = Color(0xFF1E1E1E),
        surfaceTop = Color(0xFF333333),
        barSurface = Color(0xF0000000),
        floatingBarSurface = Color(0xEB202022),
        floatingBarBlurTint = Color(0xAD202022),
        glassButtonSurface = Color(0xE828282B),
        glassButtonBlurTint = Color(0xA628282B),
        labelPrimary = Color(0xEBFFFFFF),
        labelSecondary = Color(0x8CFFFFFF),
        labelTertiary = Color(0x4DFFFFFF),
        labelQuaternary = Color(0x26FFFFFF),
        divider = Color(0x2EFFFFFF),
        hairlineDivider = Color(0x22FFFFFF),
        container4 = Color(0x14FFFFFF),
        container8 = Color(0x1FFFFFFF),
        container12 = Color(0x33FFFFFF),
        container16 = Color(0x40FFFFFF),
        secondaryButton = Color(0xFF353535),
        secondaryButtonPressed = Color(0xFF474747),
        dialogButton = Color(0x1AFFFFFF),
        controlsTrack = Color(0x40FFFFFF),
        pressOverlay = Color(0x33FFFFFF),
        hoverOverlay = Color(0x26FFFFFF),
        rimHighlightTop = Color(0x42FFFFFF),
        rimHighlightBottom = Color(0x14FFFFFF),
        rimBorder = Color(0x29FFFFFF),
        success = Color(0xFF24B232),
        successContainer = Color(0xFF16331B),
        onSuccessContainer = Color(0xFF9DF0A6),
        warning = Color(0xFFF08222),
        warningContainer = Color(0xFF392B1B),
        onWarningContainer = Color(0xFFFFD3A8),
        error = Color(0xFFFF6C61),
        errorContainer = Color(0xFF3D1E1C),
        onErrorContainer = Color(0xFFFFC5C0),
        mask = Color(0x99000000),
        paletteId = "blue",
        barTop = Color(0xFF3D94F5),
        barMid = Color(0xFF5EAFF0),
        barBottom = Color(0xFF82CCEE),
        costBarTop = Color(0xFF28D448),
        costBarMid = Color(0xFF5CE676),
        costBarBottom = Color(0xFF96F2A7),
        heroGlowPrimary = Color(0xFF1A8CFF),
        heroGlowSecondary = Color(0xFF29B6F6),
        chartColors = CouiSpecs.curatedPalettes.first { it.id == "blue" }.chartDark.map { Color(it) },
        tileBlueBg = Color(0xFF132236),
        tileBlueAccent = Color(0xFF42A5FF),
        tileCyanBg = Color(0xFF102530),
        tileCyanAccent = Color(0xFF28D6E8),
        tileOrangeBg = Color(0xFF2E1E12),
        tileOrangeAccent = Color(0xFFFF9838),
        tileVioletBg = Color(0xFF221833),
        tileVioletAccent = Color(0xFFB87AFF),
        tileMintBg = Color(0xFF102822),
        tileMintAccent = Color(0xFF2EE0B2)
      ) else CouiColors(
        isDark = false,
        primary = scheme.primary,
        onPrimary = scheme.onPrimary,
        primaryText = scheme.primary,
        primaryContainer = scheme.primaryContainer,
        onPrimaryContainer = scheme.onPrimaryContainer,
        secondaryTint = scheme.primary.copy(alpha = 0.15f),
        primaryDisabled = scheme.primary.copy(alpha = 0.30f),
        focusOutline = scheme.primary.copy(alpha = 0.40f),
        pageBackground = Color(0xFFF0F1F2),
        cardBackground = Color.White,
        cardPressed = Color(0xFFE6E6E6),
        surfacePanel = Color.White,
        surfaceTop = Color.White,
        barSurface = Color(0xF0F0F1F2),
        floatingBarSurface = Color(0xF2F6F6F7),
        floatingBarBlurTint = Color(0x8FF5F6F7),
        glassButtonSurface = Color(0xF6F8F8F9),
        glassButtonBlurTint = Color(0x94F6F6F7),
        labelPrimary = Color(0xE6000000),
        labelSecondary = Color(0x8A000000),
        labelTertiary = Color(0x42000000),
        labelQuaternary = Color(0x14000000),
        divider = Color(0x1A000000),
        hairlineDivider = Color(0x14000000),
        container4 = Color(0x0A000000),
        container8 = Color(0x0F000000),
        container12 = Color(0x1F000000),
        container16 = Color(0x29000000),
        secondaryButton = Color(0xFFEBEBEB),
        secondaryButtonPressed = Color(0xFFDCDCDC),
        dialogButton = Color(0x14000000),
        controlsTrack = Color(0x29000000),
        pressOverlay = Color(0x1F000000),
        hoverOverlay = Color(0x14000000),
        rimHighlightTop = Color(0xD9FFFFFF),
        rimHighlightBottom = Color(0x33FFFFFF),
        rimBorder = Color(0x1F000000),
        success = Color(0xFF00BD13),
        successContainer = Color(0xFFE1F6E4),
        onSuccessContainer = Color(0xFF005C0A),
        warning = Color(0xFFFF7700),
        warningContainer = Color(0xFFFFEFE0),
        onWarningContainer = Color(0xFF8F3E00),
        error = Color(0xFFDB382C),
        errorContainer = Color(0xFFFDE8E6),
        onErrorContainer = Color(0xFF911B13),
        mask = Color(0x33000000),
        paletteId = "blue",
        barTop = Color(0xFF1E90FF),
        barMid = Color(0xFF4CB6FF),
        barBottom = Color(0xFF84D9FF),
        costBarTop = Color(0xFF14CF38),
        costBarMid = Color(0xFF52E66E),
        costBarBottom = Color(0xFF9CF5AC),
        heroGlowPrimary = Color(0xFF0080FF),
        heroGlowSecondary = Color(0xFF29B6F6),
        chartColors = CouiSpecs.curatedPalettes.first { it.id == "blue" }.chartLight.map { Color(it) },
        tileBlueBg = Color(0xFFEFF6FF),
        tileBlueAccent = Color(0xFF0080FF),
        tileCyanBg = Color(0xFFECF9FF),
        tileCyanAccent = Color(0xFF00A3FF),
        tileOrangeBg = Color(0xFFFFF5EA),
        tileOrangeAccent = Color(0xFFFF7A00),
        tileVioletBg = Color(0xFFF5F0FF),
        tileVioletAccent = Color(0xFF9B4DFF),
        tileMintBg = Color(0xFFECFAF5),
        tileMintAccent = Color(0xFF00B88A)
      )
    }
  }

  /**
   * COUI 17 `COUIButton`: soft full capsule (`minHeight = 44.dp`), press sink scale,
   * luminous top rim on filled/subtle capsules, and COUI state overlay.
   */
  @Composable
  override fun ActionButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier,
    variant: ActionStyle,
    enabled: Boolean,
    filledWidth: Boolean,
    leadingIcon: Int?,
    contentDescription: String?
  ) {
    val coui = couiColors()
    if (LocalCouiInToolbarSurface.current && variant == ActionStyle.Quiet) {
      CouiGlassCapsuleButton(
        label = label,
        onClick = onClick,
        coui = coui,
        leadingIcon = leadingIcon,
        modifier = if (contentDescription != null) {
          modifier.semantics { this.contentDescription = contentDescription }
        } else modifier
      )
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      CouiKitButton(
        label = label,
        onClick = onClick,
        variant = variant,
        enabled = enabled,
        filledWidth = filledWidth,
        leadingIcon = leadingIcon,
        coui = coui,
        modifier = if (contentDescription != null) {
          modifier.semantics { this.contentDescription = contentDescription }
        } else modifier
      )
      return
    }
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val indication = rememberCouiIndication(coui)
    val shape = CircleShape

    val containerColor = when (variant) {
      ActionStyle.Filled -> if (enabled) coui.primary else coui.primaryDisabled
      ActionStyle.Subtle -> if (enabled) coui.container8 else coui.container4
      ActionStyle.Outline -> if (enabled) coui.container4 else Color.Transparent
      ActionStyle.Quiet -> Color.Transparent
    }
    val textColor = when (variant) {
      ActionStyle.Filled -> if (enabled) coui.onPrimary else coui.onPrimary.copy(alpha = 0.55f)
      ActionStyle.Subtle -> if (enabled) coui.labelPrimary else coui.labelTertiary
      ActionStyle.Outline -> if (enabled) coui.labelPrimary else coui.labelTertiary
      ActionStyle.Quiet -> if (enabled) coui.primaryText else coui.labelTertiary
    }
    val horizontalPad = if (variant == ActionStyle.Quiet) 10.dp else 18.dp
    val minHeight = if (variant == ActionStyle.Quiet) 36.dp else 40.dp

    val base = modifier
      .then(if (filledWidth) Modifier.fillMaxWidth() else Modifier)
      .couiPressScale(pressed = pressed, enabled = enabled, pressedScale = 0.96f)
      .defaultMinSize(minWidth = 44.dp, minHeight = minHeight)
      .clip(shape)
      .background(containerColor, shape)
      .then(
        when (variant) {
          ActionStyle.Outline -> Modifier.border(
            width = 0.5.dp,
            color = if (enabled) coui.hairlineDivider else coui.labelQuaternary,
            shape = shape
          )
          ActionStyle.Filled -> Modifier.couiLuminousRim(
            shape = shape,
            topHighlight = Color.White.copy(alpha = if (coui.isDark) 0.28f else 0.42f),
            bottomHighlight = Color.White.copy(alpha = 0.08f),
            strokeWidth = 0.85.dp,
            innerGlowAlpha = if (coui.isDark) 0.03f else 0.08f,
            isDark = coui.isDark,
            outerHairline = false
          )
          ActionStyle.Subtle -> Modifier
          ActionStyle.Quiet -> Modifier
        }
      )
      .focusOutline(interaction, shape)
      .clickable(
        interactionSource = interaction,
        indication = indication,
        enabled = enabled,
        role = Role.Button,
        onClick = onClick
      )
      .semantics {
        if (contentDescription != null) this.contentDescription = contentDescription
      }
      .padding(horizontal = horizontalPad, vertical = 10.dp)

    CompositionLocalProvider(LocalContentColor provides textColor) {
      Row(
        modifier = base,
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
      ) {
        if (leadingIcon != null) {
          Icon(
            painter = painterResource(leadingIcon),
            contentDescription = null,
            modifier = Modifier.size(18.dp),
            tint = textColor
          )
          Spacer(Modifier.width(6.dp))
        }
        Text(
          text = label,
          style = MaterialTheme.typography.labelLarge.copy(
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium
          ),
          color = textColor,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
  }

  /**
   * COUI 17 circular icon button (`48.dp` min target, soft press scale + circular state tint).
   */
  @Composable
  override fun IconAction(
    icon: Int,
    contentDescription: String,
    onClick: (() -> Unit)?,
    modifier: Modifier,
    enabled: Boolean,
    tint: Color,
    targetSize: Dp,
    iconSize: Dp
  ) {
    val coui = couiColors()
    if (LocalCouiInToolbarSurface.current) {
      val rendered = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
        CouiKitTopBarOrbButton(
          icon = icon,
          contentDescription = contentDescription,
          onClick = { onClick?.invoke() },
          coui = coui,
          enabled = enabled && onClick != null,
          modifier = modifier
        )
      if (rendered) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        CouiKitCircleIconButton(
          icon = icon,
          contentDescription = contentDescription,
          onClick = { onClick?.invoke() },
          coui = coui,
          enabled = enabled && onClick != null,
          modifier = modifier
        )
        return
      }
    }
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val active = enabled && onClick != null
    val resolvedTint = if (enabled) tint else coui.labelTertiary
    val size = maxOf(targetSize, TouchMin)

    Box(
      modifier = modifier
        .sizeIn(minWidth = size, minHeight = size)
        .couiPressScale(pressed = pressed, enabled = active, pressedScale = 0.92f)
        .clip(CircleShape)
        .focusOutline(interaction, CircleShape)
        .clickable(
          interactionSource = interaction,
          indication = rememberCouiIndication(coui),
          enabled = active,
          role = Role.Button,
          onClick = { onClick?.invoke() }
        ),
      contentAlignment = Alignment.Center
    ) {
      Icon(
        painter = painterResource(icon),
        contentDescription = contentDescription,
        modifier = Modifier.size(iconSize),
        tint = resolvedTint
      )
    }
  }

  /**
   * COUI 17 `COUISwitch`:
   * - Track `44.dp × 24.dp`, thumb `18.dp` with `3.dp` inset (`Travel = 20.dp`)
   * - Spring toggle (`response 0.4, damping 0.7`) + mid-flight 1.3x horizontal thumb stretch
   * - Supports finger drag across track with velocity snap
   */
  @Composable
  override fun SwitchRow(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier,
    enabled: Boolean,
    label: String,
    showLabel: Boolean
  ) {
    val coui = couiColors()
    if (!showLabel) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        CouiKitSwitch(
          checked = checked,
          onCheckedChange = onCheckedChange,
          enabled = enabled,
          dark = coui.isDark,
          modifier = modifier.semantics { contentDescription = label }
        )
      } else {
        CouiSwitch(
          checked = checked,
          onCheckedChange = onCheckedChange,
          coui = coui,
          enabled = enabled,
          modifier = modifier.semantics { contentDescription = label }
        )
      }
    } else {
      val interaction = remember { MutableInteractionSource() }
      Row(
        modifier = modifier
          .fillMaxWidth()
          .clip(CouiShapes.InnerTile)
          .toggleable(
            value = checked,
            interactionSource = interaction,
            indication = rememberCouiIndication(coui),
            enabled = enabled,
            role = Role.Switch,
            onValueChange = onCheckedChange
          )
          .heightIn(min = TouchMin)
          .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
      ) {
        Text(
          text = label,
          modifier = Modifier.weight(1f),
          style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Normal),
          color = if (enabled) coui.labelPrimary else coui.labelTertiary
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          CouiKitSwitch(
            checked = checked,
            onCheckedChange = null,
            enabled = enabled,
            dark = coui.isDark,
            onDragCheckedChange = onCheckedChange
          )
        } else {
          CouiSwitch(
            checked = checked,
            onCheckedChange = null,
            coui = coui,
            enabled = enabled
          )
        }
      }
    }
  }

  /**
   * COUI 17 `COUIEditText`:
   * - When [label] is blank (search inputs), renders the ColorOS 17 floating white search
   *   capsule (`CircleShape`, `46.dp`, bright specular rim + soft diffused shadow).
   * - Otherwise renders a clean `15.dp` COUI rounded card input with crisp focus border.
   */
  @Composable
  override fun FormField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier,
    enabled: Boolean,
    readOnly: Boolean,
    singleLine: Boolean,
    isPassword: Boolean,
    supportingText: String?,
    errorText: String?,
    placeholder: String?,
    keyboardType: KeyboardType,
    clearable: Boolean
  ) {
    val coui = couiColors()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      CouiKitFormField(
        value = value,
        onValueChange = onValueChange,
        label = label,
        enabled = enabled,
        readOnly = readOnly,
        singleLine = singleLine,
        isPassword = isPassword,
        supportingText = supportingText,
        errorText = errorText,
        placeholder = placeholder,
        keyboardType = keyboardType,
        clearable = clearable,
        coui = coui,
        onClearButton = {
          IconAction(
            icon = Symbols.Dismiss,
            contentDescription = "清空",
            onClick = { onValueChange("") },
            modifier = Modifier,
            enabled = true,
            tint = coui.labelSecondary,
            targetSize = 36.dp,
            iconSize = 18.dp
          )
        },
        modifier = modifier
      )
      return
    }
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val isError = errorText != null
    val isSearchCapsule = label.isBlank() && singleLine && !isPassword
    val fieldShape = if (isSearchCapsule) CircleShape else CouiShapes.Input
    val borderColor by animateColorAsState(
      targetValue = when {
        isError -> coui.error
        focused -> coui.primary
        !enabled -> coui.labelQuaternary
        isSearchCapsule -> if (coui.isDark) Color.White.copy(alpha = 0.16f) else Color.White
        else -> coui.divider
      },
      animationSpec = if (motionEnabled()) tween(160) else snap(),
      label = "couiFieldBorder"
    )
    val borderWidth by animateDpAsState(
      targetValue = when {
        focused || isError -> 1.5.dp
        isSearchCapsule -> 1.dp
        else -> 0.75.dp
      },
      animationSpec = if (motionEnabled()) tween(160) else snap(),
      label = "couiFieldBorderWidth"
    )

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      if (label.isNotBlank()) {
        Text(
          text = label,
          style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
          color = when {
            isError -> coui.error
            focused -> coui.primaryText
            else -> coui.labelSecondary
          }
        )
      }
      BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        readOnly = readOnly,
        singleLine = singleLine,
        interactionSource = interaction,
        textStyle = MaterialTheme.typography.bodyLarge.copy(
          color = if (enabled) coui.labelPrimary else coui.labelTertiary
        ),
        cursorBrush = SolidColor(if (isError) coui.error else coui.primary),
        keyboardOptions = KeyboardOptions(
          keyboardType = if (isPassword) KeyboardType.Password else keyboardType
        ),
        visualTransformation = if (isPassword) PasswordVisualTransformation() else VisualTransformation.None,
        decorationBox = { innerTextField ->
          val bgColor = when {
            isSearchCapsule -> if (coui.isDark) Color(0xFF232325) else Color(0xFFF5F6F7)
            enabled -> coui.container4
            else -> coui.container4.copy(alpha = 0.5f)
          }
          Row(
            modifier = Modifier
              .fillMaxWidth()
              .heightIn(min = if (isSearchCapsule) 42.dp else 48.dp)
              .then(
                if (isSearchCapsule) Modifier.couiSoftCapsuleShadow(
                  color = Color.Black.copy(alpha = if (coui.isDark) 0.26f else 0.055f),
                  blurRadius = 10.dp,
                  offsetY = 3.dp
                ) else Modifier
              )
              .clip(fieldShape)
              .background(bgColor)
              .then(
                if (focused || isError || isSearchCapsule) {
                  Modifier.border(
                    width = if (focused || isError) borderWidth else 0.85.dp,
                    color = borderColor,
                    shape = fieldShape
                  )
                } else Modifier
              )
              .padding(
                start = if (isSearchCapsule) 18.dp else 16.dp,
                end = if (clearable && value.isNotEmpty()) 4.dp else 18.dp,
                top = if (isSearchCapsule) 10.dp else 12.dp,
                bottom = if (isSearchCapsule) 10.dp else 12.dp
              ),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
              if (value.isEmpty() && !placeholder.isNullOrBlank()) {
                Text(
                  text = placeholder,
                  style = MaterialTheme.typography.bodyLarge,
                  color = coui.labelSecondary.copy(alpha = 0.78f),
                  maxLines = if (singleLine) 1 else Int.MAX_VALUE,
                  overflow = TextOverflow.Ellipsis
                )
              }
              innerTextField()
            }
            if (clearable && enabled && !readOnly && value.isNotEmpty()) {
              IconAction(
                icon = Symbols.Dismiss,
                contentDescription = "清空",
                onClick = { onValueChange("") },
                modifier = Modifier,
                enabled = true,
                tint = coui.labelSecondary,
                targetSize = 36.dp,
                iconSize = 18.dp
              )
            }
          }
        }
      )
      val message = errorText ?: supportingText
      if (!message.isNullOrBlank()) {
        Text(
          text = message,
          style = MaterialTheme.typography.bodySmall,
          color = if (isError) coui.error else coui.labelSecondary
        )
      }
    }
  }

  /**
   * COUI 17 `COUIAlertDialog` + `COUIButtonBarLayout`:
   * - `28.dp` `Large.XL` squircle panel (`surfacePanel`) with luminous top rim highlight
   * - Centered/clean 20sp medium title + 14sp secondary subtitle
   * - Capsule dialog button bar: side-by-side when 2 concise buttons fit, stacked otherwise
   */
  @Composable
  override fun FormDialog(
    onDismissRequest: () -> Unit,
    modifier: Modifier,
    title: String?,
    subtitle: String?,
    confirmText: String?,
    onConfirm: (() -> Unit)?,
    dismissText: String?,
    body: @Composable ColumnScope.() -> Unit
  ) {
    val coui = couiColors()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && CouiKitDialog(
        onDismissRequest = onDismissRequest,
        title = title,
        subtitle = subtitle,
        confirmText = confirmText,
        onConfirm = onConfirm,
        dismissText = dismissText,
        coui = coui,
        body = body,
        modifier = modifier
      )
    ) {
      return
    }
    Dialog(
      onDismissRequest = onDismissRequest,
      properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
      Surface(
        modifier = modifier
          .padding(horizontal = 24.dp, vertical = 24.dp)
          .widthIn(min = 280.dp, max = 380.dp)
          .imePadding()
          .shadow(
            elevation = if (coui.isDark) 24.dp else 18.dp,
            shape = CouiShapes.Dialog,
            ambientColor = Color.Black.copy(alpha = if (coui.isDark) 0.55f else 0.16f),
            spotColor = Color.Black.copy(alpha = if (coui.isDark) 0.65f else 0.18f)
          )
          .couiLuminousRim(
            shape = CouiShapes.Dialog,
            topHighlight = coui.rimHighlightTop.copy(alpha = if (coui.isDark) 0.34f else 0.85f),
            bottomHighlight = coui.rimHighlightBottom,
            strokeWidth = 1.dp,
            isDark = coui.isDark,
            outerHairline = false
          ),
        shape = CouiShapes.Dialog,
        color = coui.surfacePanel,
        contentColor = coui.labelPrimary
      ) {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .padding(top = 24.dp, start = 24.dp, end = 24.dp, bottom = 20.dp)
        ) {
          if (!title.isNullOrBlank()) {
            Text(
              text = title,
              style = MaterialTheme.typography.titleLarge.copy(
                fontSize = 19.sp,
                fontWeight = FontWeight.SemiBold
              ),
              color = coui.labelPrimary,
              modifier = Modifier
                .fillMaxWidth()
                .semantics { heading() }
            )
          }
          if (!subtitle.isNullOrBlank()) {
            Spacer(Modifier.height(if (title.isNullOrBlank()) 0.dp else 8.dp))
            Text(
              text = subtitle,
              style = MaterialTheme.typography.bodyMedium,
              color = coui.labelSecondary
            )
          }
          Spacer(Modifier.height(14.dp))
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .weight(1f, fill = false)
              .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = body
          )
          if (confirmText != null || dismissText != null) {
            Spacer(Modifier.height(20.dp))
            val stack = confirmText != null && dismissText != null &&
              (confirmText.length + dismissText.length > 10)
            if (stack) {
              Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
              ) {
                ActionButton(
                  label = confirmText,
                  onClick = { onConfirm?.invoke() },
                  modifier = Modifier,
                  variant = ActionStyle.Filled,
                  enabled = onConfirm != null,
                  filledWidth = true,
                  leadingIcon = null,
                  contentDescription = null
                )
                ActionButton(
                  label = dismissText,
                  onClick = onDismissRequest,
                  modifier = Modifier,
                  variant = ActionStyle.Subtle,
                  enabled = true,
                  filledWidth = true,
                  leadingIcon = null,
                  contentDescription = null
                )
              }
            } else {
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
              ) {
                if (dismissText != null) {
                  ActionButton(
                    label = dismissText,
                    onClick = onDismissRequest,
                    modifier = Modifier.weight(1f),
                    variant = ActionStyle.Subtle,
                    enabled = true,
                    filledWidth = true,
                    leadingIcon = null,
                    contentDescription = null
                  )
                }
                if (confirmText != null) {
                  ActionButton(
                    label = confirmText,
                    onClick = { onConfirm?.invoke() },
                    modifier = Modifier.weight(1f),
                    variant = ActionStyle.Filled,
                    enabled = onConfirm != null,
                    filledWidth = true,
                    leadingIcon = null,
                    contentDescription = null
                  )
                }
              }
            }
          }
        }
      }
    }
  }

  /**
   * Authentic ColorOS 17 `COUILoadingView` (matching `COUI-Kit` `LoadingDialogDefaults`):
   * 1267ms 2-phase sweeping arc (`trimFirst` / `trimSecond` cubic curves, `90° -> 450°` rotation).
   */
  @Composable
  override fun Busy(
    modifier: Modifier,
    size: Dp,
    strokeWidth: Dp,
    color: Color
  ) {
    if (!motionEnabled()) {
      Icon(
        painter = painterResource(Symbols.ArrowSync),
        contentDescription = "正在加载",
        modifier = modifier.size(size),
        tint = color
      )
      return
    }
    val transition = rememberInfiniteTransition(label = "couiLoading")
    val frame by transition.animateFloat(
      initialValue = 0f,
      targetValue = 75f,
      animationSpec = infiniteRepeatable(
        animation = tween(durationMillis = 1267, easing = LinearEasing),
        repeatMode = RepeatMode.Restart
      ),
      label = "couiLoadingFrame"
    )
    Canvas(
      modifier = modifier
        .semantics { progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate }
        .size(size)
    ) {
      val current = frame.coerceAtMost(75f)
      val middle = 37f
      val trim: Float
      val offset: Float
      if (current <= middle) {
        val p = CouiLoadingTrimFirst.transform(current / middle)
        trim = 0.72f - 0.56f * p
        offset = 0.25f * p
      } else {
        val p = CouiLoadingTrimSecond.transform((current - middle) / (75f - middle))
        trim = 0.16f + 0.56f * p
        offset = 0.25f + 0.75f * p
      }
      val rotation = 90f + 360f * (current / 75f)
      val strokePx = maxOf(strokeWidth.toPx(), 2.2.dp.toPx())
      val inset = strokePx / 2f
      val arcSize = Size(this.size.width - strokePx, this.size.height - strokePx)
      drawArc(
        color = color,
        startAngle = rotation + offset * 360f - 90f,
        sweepAngle = (trim * 360f).coerceIn(18f, 290f),
        useCenter = false,
        topLeft = Offset(inset, inset),
        size = arcSize,
        style = Stroke(width = strokePx, cap = StrokeCap.Round)
      )
    }
  }

  /**
   * COUI 17 `COUIHorizontalProgressBar`: capsule track (`6.dp`) with cleanly clipped fill.
   */
  @Composable
  override fun Meter(fraction: Float, modifier: Modifier) {
    val coui = couiColors()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      CouiKitProgressBar(fraction = fraction, coui = coui, modifier = modifier)
      return
    }
    val clamped = fraction.coerceIn(0f, 1f)
    Canvas(
      modifier = modifier
        .semantics { progressBarRangeInfo = ProgressBarRangeInfo(clamped, 0f..1f) }
        .fillMaxWidth()
        .height(6.dp)
    ) {
      val radius = size.height / 2f
      val trackPath = Path().apply {
        addRoundRect(RoundRect(0f, 0f, size.width, size.height, CornerRadius(radius, radius)))
      }
      clipPath(trackPath) {
        drawRect(color = coui.container8, size = size)
        if (clamped > 0f) {
          drawRect(color = coui.primary, size = Size(size.width * clamped, size.height))
        }
      }
    }
  }

  /**
   * COUI 17 `COUIRadioButton` row: `24.dp` ring (`9.2/24` radius) morphing with a
   * `1 -> 1.08 -> 1` pulse into a solid primary disc + `6/24` white center dot.
   */
  @Composable
  override fun RadioRow(
    selected: Boolean,
    onSelect: () -> Unit,
    label: String,
    modifier: Modifier,
    description: String?,
    leading: @Composable (() -> Unit)?
  ) {
    val coui = couiColors()
    val interaction = remember { MutableInteractionSource() }
    Row(
      modifier = modifier
        .fillMaxWidth()
        .clip(CouiShapes.InnerTile)
        .selectable(
          selected = selected,
          interactionSource = interaction,
          indication = rememberCouiIndication(coui),
          role = Role.RadioButton,
          onClick = onSelect
        )
        .heightIn(min = 54.dp)
        .padding(horizontal = 12.dp, vertical = 10.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      leading?.invoke()
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
          text = label,
          style = MaterialTheme.typography.titleMedium.copy(
            fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal
          ),
          color = coui.labelPrimary
        )
        if (!description.isNullOrBlank()) {
          Text(
            text = description,
            style = MaterialTheme.typography.bodySmall,
            color = coui.labelSecondary
          )
        }
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        CouiKitRadioButton(selected = selected)
      } else {
        CouiRadioButton(selected = selected, coui = coui)
      }
    }
  }

  /**
   * COUI 17 `COUISegmentButtonLayout` (capsule segmented control with sliding elevated
   * capsule indicator on COUI spring physics) and scrollable `ChipTabRow` capsules for long lists.
   */
  @Composable
  override fun OptionGroup(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier,
    scrollable: Boolean
  ) {
    if (options.isEmpty()) return
    val coui = couiColors()
    BoxWithConstraints(modifier.fillMaxWidth()) {
      val font = LocalDensity.current.fontScale
      // Estimate realistic per-label width (Latin ~7.5dp, CJK ~13.5dp) so 2–4 item bars
      // like "Token | 费用 | 对比 | 活跃" stay inside genuine COUI SegmentedControl.
      val maxLabelDp = options.maxOf { label ->
        val textWidth = label.sumOf { ch -> if (ch.code < 128) 7.5 else 13.5 }.toFloat()
        maxOf(48f, textWidth * font + 16f)
      }
      val scroll = scrollable ||
        options.size > 4 ||
        (maxLabelDp * options.size).dp > maxWidth

      if (scroll) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
          selectedIndex in options.indices &&
          CouiKitChipTabRow(
            options = options,
            selectedIndex = selectedIndex,
            onSelect = onSelect,
            coui = coui,
            backgroundColor = coui.cardBackground
          )
        ) {
          return@BoxWithConstraints
        }
        val track = rememberScrollState()
        val width = maxWidth
        LaunchedEffect(selectedIndex, width, track.maxValue) {
          if (track.maxValue in 1 until Int.MAX_VALUE && options.size > 1 && selectedIndex in options.indices) {
            track.scrollTo((track.maxValue.toLong() * selectedIndex / options.lastIndex).toInt().coerceAtLeast(0))
          }
        }
        Row(
          modifier = Modifier
            .fillMaxWidth()
            .selectableGroup()
            .horizontalScroll(track)
            .padding(vertical = 4.dp),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          options.forEachIndexed { index, text ->
            CouiChipTab(
              text = text,
              selected = index == selectedIndex,
              coui = coui,
              role = Role.RadioButton,
              onClick = { if (index != selectedIndex) onSelect(index) }
            )
          }
        }
      } else {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && selectedIndex in options.indices) {
          CouiKitSegmentedControl(
            options = options,
            selectedIndex = selectedIndex,
            onSelect = onSelect,
            dark = coui.isDark
          )
          return@BoxWithConstraints
        }
        val safeSelected = selectedIndex.coerceIn(0, options.lastIndex)
        val hasValidSelection = selectedIndex in options.indices
        val trackPad = 4.dp
        val trackHeight = 40.dp
        val innerWidth = (maxWidth - trackPad * 2).coerceAtLeast(1.dp)
        val segmentWidth = innerWidth / options.size
        val indicatorOffset by animateDpAsState(
          targetValue = segmentWidth * safeSelected,
          animationSpec = if (motionEnabled()) CouiMotion.SegmentIndicatorDp else snap(),
          label = "couiSegmentOffset"
        )
        // Exact CouiSegmentedControlDefaults tokens (0x0F000000 / 0x1FFFFFFF track;
        // 0xB2FFFFFF / 0x33FFFFFF indicator with subtle drop shadow — zero fake rim).
        val trackColor = if (coui.isDark) Color(0x1FFFFFFF) else Color(0x0F000000)
        val indicatorColor = if (coui.isDark) Color(0x33FFFFFF) else Color(0xB2FFFFFF)

        Box(
          modifier = Modifier
            .fillMaxWidth()
            .height(trackHeight)
            .clip(CircleShape)
            .background(trackColor)
            .padding(trackPad)
            .selectableGroup()
        ) {
          if (hasValidSelection) {
            Box(
              modifier = Modifier
                .offset(x = indicatorOffset)
                .width(segmentWidth)
                .fillMaxHeight()
                .couiSoftCapsuleShadow(
                  color = Color.Black.copy(alpha = if (coui.isDark) 0.14f else 0.055f),
                  blurRadius = 6.dp,
                  offsetY = 2.dp
                )
                .clip(CircleShape)
                .background(indicatorColor)
            )
          }
          Row(Modifier.fillMaxWidth().fillMaxHeight()) {
            options.forEachIndexed { index, text ->
              val active = index == selectedIndex
              val interaction = remember { MutableInteractionSource() }
              val pressed by interaction.collectIsPressedAsState()
              val textColor by animateColorAsState(
                targetValue = if (active) coui.labelPrimary else coui.labelSecondary,
                animationSpec = if (motionEnabled()) tween(160) else snap(),
                label = "couiSegmentLabel"
              )
              Box(
                modifier = Modifier
                  .weight(1f)
                  .fillMaxHeight()
                  .couiPressScale(pressed = pressed, pressedScale = 0.96f)
                  .clip(CircleShape)
                  .selectable(
                    selected = active,
                    interactionSource = interaction,
                    indication = rememberCouiIndication(coui),
                    role = Role.RadioButton,
                    onClick = { if (!active) onSelect(index) }
                  )
                  .padding(horizontal = 8.dp),
                contentAlignment = Alignment.Center
              ) {
                Text(
                  text = text,
                  style = MaterialTheme.typography.labelLarge.copy(
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium
                  ),
                  color = textColor,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis,
                  textAlign = TextAlign.Center
                )
              }
            }
          }
        }
      }
    }
  }

  /**
   * COUI 17 `COUICheckBox`: `24.dp` rounded-square checkbox with `1 -> 1.08 -> 1` pop and smooth
   * stroke checkmark.
   */
  @Composable
  override fun SelectionCheck(checked: Boolean, modifier: Modifier, enabled: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      CouiKitCheckbox(checked = checked, enabled = enabled, modifier = modifier)
      return
    }
    val coui = couiColors()
    val animate = motionEnabled()
    val progress by animateFloatAsState(
      targetValue = if (checked) 1f else 0f,
      animationSpec = if (animate) tween(240, easing = CouiCheckEasing) else snap(),
      label = "couiCheckProgress"
    )
    val bounce = remember { Animatable(1f) }
    var first by remember { mutableStateOf(true) }
    LaunchedEffect(checked, animate) {
      if (first) {
        first = false
        return@LaunchedEffect
      }
      if (!enabled || !animate) return@LaunchedEffect
      bounce.snapTo(1f)
      bounce.animateTo(
        targetValue = 1f,
        animationSpec = keyframes {
          durationMillis = 280
          1.08f at 130 using CouiCheckEasing
        }
      )
    }

    val fillColor = if (enabled) coui.primary else coui.primaryDisabled
    val ringColor = if (enabled) coui.labelTertiary else coui.labelQuaternary
    val markColor = if (enabled) coui.onPrimary else coui.onPrimary.copy(alpha = 0.5f)

    Canvas(modifier = modifier.requiredSize(24.dp)) {
      val d = size.minDimension
      val scale = bounce.value
      val side = d * 0.80f * scale
      val inset = (d - side) / 2f
      val corner = side * 0.30f

      if (progress < 1f) {
        drawRoundRect(
          color = ringColor,
          topLeft = Offset(inset, inset),
          size = Size(side, side),
          cornerRadius = CornerRadius(corner, corner),
          style = Stroke(width = d * 0.065f),
          alpha = (1f - progress).coerceIn(0f, 1f)
        )
      }
      if (progress > 0f) {
        drawRoundRect(
          color = fillColor,
          topLeft = Offset(inset, inset),
          size = Size(side, side),
          cornerRadius = CornerRadius(corner, corner),
          alpha = (progress * 1.35f).coerceIn(0f, 1f)
        )
        val p1 = Offset(d * 0.30f, d * 0.51f)
        val p2 = Offset(d * 0.44f, d * 0.65f)
        val p3 = Offset(d * 0.71f, d * 0.37f)
        val checkPath = Path().apply {
          moveTo(p1.x, p1.y)
          val firstLeg = (progress / 0.45f).coerceIn(0f, 1f)
          lineTo(
            p1.x + (p2.x - p1.x) * firstLeg,
            p1.y + (p2.y - p1.y) * firstLeg
          )
          if (progress > 0.45f) {
            val secondLeg = ((progress - 0.45f) / 0.55f).coerceIn(0f, 1f)
            lineTo(
              p2.x + (p3.x - p2.x) * secondLeg,
              p2.y + (p3.y - p2.y) * secondLeg
            )
          }
        }
        drawPath(
          path = checkPath,
          color = markColor,
          style = Stroke(width = d * 0.085f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        )
      }
    }
  }

  /**
   * COUI 17 `COUITopAppBar` with signature floating circular glass action orbs
   * (`TopAppBarButton`, matching real ColorOS 17 Clock/Settings top bar buttons).
   */
  @Composable
  override fun DetailBar(
    title: String,
    modifier: Modifier,
    onBack: (() -> Unit)?,
    onHome: (() -> Unit)?,
    scrolled: () -> Boolean,
    subtitle: String?,
    actions: @Composable RowScope.() -> Unit
  ) {
    val coui = couiColors()
    val fullBleedTop = LocalCouiFullBleedTop.current
    val isScrolled = scrolled()
    val barBg by animateColorAsState(
      targetValue = if (isScrolled) coui.barSurface else coui.pageBackground,
      animationSpec = if (motionEnabled()) tween(180) else snap(),
      label = "couiTopBarBg"
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      CouiKitDetailBar(
        title = title,
        subtitle = subtitle,
        barBg = barBg,
        coui = coui,
        fullBleedTop = fullBleedTop,
        isScrolled = isScrolled,
        onBack = onBack,
        onHome = onHome,
        actions = actions,
        modifier = modifier
      )
      return
    }
    Column(
      modifier = modifier
        .fillMaxWidth()
        .background(barBg)
        .then(if (fullBleedTop) Modifier.statusBarsPadding() else Modifier)
    ) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(min = 56.dp)
          .padding(horizontal = 12.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        if (onBack != null) {
          CouiGlassOrbButton(
            icon = Symbols.Back,
            contentDescription = stringResource(R.string.back),
            onClick = onBack,
            coui = coui
          )
        } else {
          Spacer(Modifier.width(8.dp))
        }
        Column(
          modifier = Modifier
            .weight(1f)
            .padding(horizontal = 4.dp)
        ) {
          Text(
            text = title,
            modifier = Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleLarge.copy(
              fontSize = 18.sp,
              fontWeight = FontWeight.Bold
            ),
            color = coui.labelPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
          if (!subtitle.isNullOrBlank()) {
            Text(
              text = subtitle,
              style = MaterialTheme.typography.bodySmall,
              color = coui.labelSecondary,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
        }
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
          actions()
          if (onHome != null) {
            CouiGlassOrbButton(
              icon = Symbols.Home,
              contentDescription = stringResource(R.string.back_overview),
              onClick = onHome,
              coui = coui
            )
          }
        }
      }
      if (isScrolled) {
        HorizontalDivider(thickness = couiHairlineThickness(), color = coui.hairlineDivider)
      }
    }
  }

  /**
   * COUI 17 `COUICardListSelectedItemLayout`:
   * Rows inside a card group connect seamlessly into a single `24.dp` smooth squircle card
   * separated by ultra-faint `0.5.dp` inset hairlines aligned to the text start (never cutting
   * under leading icons, matching real ColorOS 17 Settings).
   */
  @Composable
  override fun DataRow(
    primary: String,
    modifier: Modifier,
    secondary: String?,
    tertiary: String?,
    leading: @Composable (() -> Unit)?,
    trailing: @Composable (() -> Unit)?,
    trailingPrimary: String?,
    trailingSecondary: String?,
    disclosure: Boolean,
    onClick: (() -> Unit)?,
    onLongClick: (() -> Unit)?,
    selected: Boolean,
    contentPadding: Dp,
    dividerAbove: Boolean,
    groupPosition: ListGroupPosition?
  ) {
    val coui = couiColors()
    val shape: Shape = when (groupPosition) {
      ListGroupPosition.First -> CouiShapes.CardTop
      ListGroupPosition.Last -> CouiShapes.CardBottom
      ListGroupPosition.Single -> CouiShapes.Card
      ListGroupPosition.Middle -> CouiShapes.CardMiddle
      null -> CouiShapes.CardMiddle
    }
    val extraTop = if (groupPosition == ListGroupPosition.First) 2.dp else 0.dp
    val extraBottom = if (groupPosition == ListGroupPosition.Last) 2.dp else 0.dp
    val horizontalPad = if (contentPadding >= 16.dp) 16.dp else contentPadding
    val rowBg = if (selected) coui.secondaryTint else coui.cardBackground
    val interaction = remember { MutableInteractionSource() }
    val indication = rememberCouiIndication(coui)

    val base = modifier
      .fillMaxWidth()
      .clip(shape)
      .background(rowBg)
      .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)

    val interactive = when {
      onLongClick != null && onClick != null -> base.combinedClickable(
        interactionSource = interaction,
        indication = indication,
        onClick = onClick,
        onLongClick = onLongClick,
        onLongClickLabel = "加入对比"
      )
      onClick != null -> base
        .focusOutline(interaction, shape)
        .clickable(
          interactionSource = interaction,
          indication = indication,
          role = Role.Button,
          onClick = onClick
        )
      else -> base
    }

    Column(interactive) {
      if (dividerAbove) {
        val startInset = when {
          horizontalPad <= 0.dp -> 0.dp
          leading != null -> horizontalPad + 40.dp
          else -> horizontalPad
        }
        val endInset = if (horizontalPad > 0.dp) horizontalPad else 0.dp
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          CouiKitDivider(startIndent = startInset, endIndent = endInset, color = coui.hairlineDivider)
        } else {
          HorizontalDivider(
            modifier = Modifier.padding(start = startInset, end = endInset),
            thickness = couiHairlineThickness(),
            color = coui.hairlineDivider
          )
        }
      }
      BoxWithConstraints(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(min = 48.dp + extraTop + extraBottom)
          .padding(
            start = horizontalPad,
            end = horizontalPad,
            top = 10.dp + extraTop,
            bottom = 10.dp + extraBottom
          ),
        contentAlignment = Alignment.CenterStart
      ) {
        val stack = LocalDensity.current.fontScale >= 1.3f || maxWidth < 250.dp
        val figures: @Composable () -> Unit = {
          if (trailingPrimary != null || trailingSecondary != null) {
            Column(horizontalAlignment = if (stack) Alignment.Start else Alignment.End) {
              if (trailingPrimary != null) {
                Text(
                  text = trailingPrimary,
                  style = MaterialTheme.typography.titleMedium.copy(
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium,
                    fontFeatureSettings = "tnum"
                  ),
                  color = coui.labelPrimary,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis
                )
              }
              if (trailingSecondary != null) {
                Text(
                  text = trailingSecondary,
                  style = MaterialTheme.typography.bodySmall.copy(
                    fontSize = 12.5.sp,
                    fontFeatureSettings = "tnum"
                  ),
                  color = coui.labelSecondary,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis
                )
              }
            }
          }
        }
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(if (trailing != null) 12.dp else 14.dp)
        ) {
          leading?.invoke()
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
              text = primary,
              style = MaterialTheme.typography.titleMedium.copy(
                fontSize = 16.sp,
                lineHeight = 22.sp,
                fontWeight = FontWeight.Medium
              ),
              color = coui.labelPrimary,
              maxLines = 2,
              overflow = TextOverflow.Ellipsis
            )
            if (!secondary.isNullOrBlank()) {
              Text(
                text = secondary,
                style = MaterialTheme.typography.bodySmall.copy(
                  fontSize = 13.sp,
                  lineHeight = 18.sp
                ),
                color = coui.labelSecondary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
              )
            }
            if (!tertiary.isNullOrBlank()) {
              Text(
                text = tertiary,
                style = MaterialTheme.typography.labelMedium.copy(fontSize = 12.sp),
                color = coui.labelTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
            if (stack) {
              Spacer(Modifier.height(4.dp))
              figures()
              trailing?.invoke()
            }
          }
          if (!stack) {
            Box(Modifier.widthIn(max = this@BoxWithConstraints.maxWidth * 0.36f)) { figures() }
          }
          if (!stack) trailing?.invoke()
          if (disclosure) DisclosureChevron(
            modifier = Modifier.size(18.dp),
            tintOverride = if (coui.isDark) Color(0x4DFFFFFF) else Color(0x42000000)
          )
        }
      }
    }
  }

  /**
   * COUI 17 `ChipTabRow`: floating category capsule pills (unselected = borderless translucent
   * tint; selected = elevated frosted white/smoked capsule with velvety ambient shadow and crisp
   * luminous rim, replacing the flat underline indicator — matching COUI Demo `ChipTab`).
   */
  @Composable
  override fun SectionTabs(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier,
    contentPadding: Dp,
    showTrack: Boolean
  ) {
    if (options.isEmpty()) return
    val sidePad = if (showTrack) maxOf(contentPadding, 16.dp) else contentPadding
    if (!showTrack) {
      OptionGroup(options, selectedIndex, onSelect, modifier.padding(horizontal = sidePad), scrollable = options.size > 4)
      return
    }
    val coui = couiColors()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
      CouiKitChipTabRow(
        options = options,
        selectedIndex = selectedIndex,
        onSelect = onSelect,
        coui = coui,
        modifier = modifier
      )
    ) {
      return
    }
    val safeIndex = selectedIndex.coerceIn(0, options.lastIndex)
    val animate = motionEnabled()
    val scrollState = rememberScrollState()
    LaunchedEffect(safeIndex, options.size, scrollState.maxValue, animate) {
      if (scrollState.maxValue > 0 && options.size > 1) {
        val target = (scrollState.maxValue.toLong() * safeIndex / options.lastIndex).toInt().coerceAtLeast(0)
        if (animate) scrollState.animateScrollTo(target) else scrollState.scrollTo(target)
      }
    }
    Row(
      modifier = modifier
        .fillMaxWidth()
        .horizontalScroll(scrollState)
        .selectableGroup()
        .padding(horizontal = sidePad, vertical = 10.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically
    ) {
      options.forEachIndexed { index, text ->
        CouiChipTab(
          text = text,
          selected = index == safeIndex,
          coui = coui,
          role = Role.Tab,
          onClick = { onSelect(index) }
        )
      }
    }
  }

  /**
   * COUI 17 `COUICard`: `24.dp` smooth superellipse squircle, pure white (light) /
   * `10%` white translucent (dark) with luminous dark-mode rim and COUI press feedback.
   */
  @Composable
  override fun AppCard(
    modifier: Modifier,
    onClick: (() -> Unit)?,
    shape: Shape,
    contentPadding: Dp,
    filled: Boolean,
    content: @Composable ColumnScope.() -> Unit
  ) {
    val coui = couiColors()
    val cardShape: Shape = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      couiKitCardShape()
    } else {
      CouiShapes.Card
    }
    val bgColor = if (filled) coui.cardBackground else Color.Transparent
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()

    val surfaceMod = modifier
      .then(
        if (onClick != null) Modifier.couiPressScale(pressed = pressed, pressedScale = 0.985f)
        else Modifier
      )
      .clip(cardShape)
      .background(bgColor, cardShape)
      .then(if (filled) Modifier.couiCardBorder(cardShape, coui) else Modifier)
      .then(
        if (onClick != null) {
          Modifier
            .focusOutline(interaction, cardShape)
            .clickable(
              interactionSource = interaction,
              indication = rememberCouiIndication(coui),
              role = Role.Button,
              onClick = onClick
            )
        } else Modifier
      )

    CompositionLocalProvider(LocalContentColor provides coui.labelPrimary) {
      Column(
        modifier = surfaceMod
          .fillMaxWidth()
          .padding(contentPadding),
        content = content
      )
    }
  }
}

/**
 * ColorOS 17 `ChipTab` pill (`34.dp` height, `54.dp` min width):
 * unselected uses a borderless soft neutral fill; selected rises with a velvety ambient shadow,
 * luminous white rim, and crisp primary ink.
 */
@Composable
internal fun CouiChipTab(
  text: String,
  selected: Boolean,
  coui: CouiColors,
  role: Role = Role.Tab,
  onClick: () -> Unit,
  modifier: Modifier = Modifier
) {
  val animate = motionEnabled()
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val bg by animateColorAsState(
    targetValue = if (selected) {
      if (coui.isDark) Color(0x33FFFFFF) else Color(0xFFFFFFFF)
    } else {
      if (coui.isDark) Color(0x1AFFFFFF) else Color(0x0F000000)
    },
    animationSpec = if (animate) tween(160) else snap(),
    label = "couiChipBg"
  )
  val fg by animateColorAsState(
    targetValue = if (selected) coui.labelPrimary else coui.labelSecondary,
    animationSpec = if (animate) tween(160) else snap(),
    label = "couiChipFg"
  )
  Box(
    modifier = modifier
      .defaultMinSize(minWidth = 52.dp)
      .height(32.dp)
      .couiPressScale(pressed = pressed, pressedScale = 0.95f)
      .then(
        if (selected) Modifier.couiSoftCapsuleShadow(
          color = Color.Black.copy(alpha = if (coui.isDark) 0.24f else 0.06f),
          blurRadius = 8.dp,
          offsetY = 2.dp
        ) else Modifier
      )
      .clip(CircleShape)
      .background(bg, CircleShape)
      .selectable(
        selected = selected,
        interactionSource = interaction,
        indication = rememberCouiIndication(coui),
        role = role,
        onClick = onClick
      )
      .padding(horizontal = 12.dp),
    contentAlignment = Alignment.Center
  ) {
    Text(
      text = text,
      style = MaterialTheme.typography.labelLarge.copy(
        fontSize = 14.sp,
        fontWeight = FontWeight.Medium
      ),
      color = fg,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

/**
 * ColorOS 17 floating circular frosted glass action orb (`TopAppBarButton`, `40.dp` visual orb
 * inside a `48.dp` accessible touch target, with velvety diffused halo & diagonal caustic rim).
 */
@Composable
internal fun CouiGlassOrbButton(
  icon: Int,
  contentDescription: String,
  onClick: () -> Unit,
  coui: CouiColors,
  modifier: Modifier = Modifier
) {
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  Box(
    modifier = modifier.sizeIn(minWidth = TouchMin, minHeight = TouchMin),
    contentAlignment = Alignment.Center
  ) {
    Box(
      modifier = Modifier
        .size(40.dp)
        .couiPressScale(pressed = pressed, pressedScale = 0.92f)
        .couiFloatingChromeShadow(isDark = coui.isDark, prominent = false)
        .clip(CircleShape)
        .background(coui.glassButtonSurface, CircleShape)
        .couiLuminousRim(
          shape = CircleShape,
          topHighlight = if (coui.isDark) Color.White.copy(alpha = 0.36f) else Color.White,
          bottomHighlight = if (coui.isDark) Color.White.copy(alpha = 0.10f) else Color.White.copy(alpha = 0.65f),
          strokeWidth = 1.15.dp,
          innerGlowAlpha = if (coui.isDark) 0.04f else 0.16f,
          isDark = coui.isDark,
          outerHairline = false
        )
        .focusOutline(interaction, CircleShape)
        .clickable(
          interactionSource = interaction,
          indication = rememberCouiIndication(coui),
          role = Role.Button,
          onClick = onClick
        ),
      contentAlignment = Alignment.Center
    ) {
      Icon(
        painter = painterResource(icon),
        contentDescription = contentDescription,
        modifier = Modifier.size(20.dp),
        tint = coui.labelPrimary
      )
    }
  }
}

/**
 * ColorOS 17 floating capsule text/icon button (`TopAppBarButton(text = true)`, `40.dp` height,
 * `60.dp` min width) for header trailing actions such as device filters and "管理账号".
 */
@Composable
internal fun CouiGlassCapsuleButton(
  label: String,
  onClick: () -> Unit,
  coui: CouiColors,
  modifier: Modifier = Modifier,
  active: Boolean = false,
  leadingIcon: Int? = null,
  trailingIcon: Int? = null
) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
    CouiKitHeaderCapsuleButton(
      label = label,
      onClick = onClick,
      coui = coui,
      active = active,
      leadingIcon = leadingIcon,
      trailingIcon = trailingIcon,
      modifier = modifier
    )
  ) {
    return
  }
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val bg = when {
    active -> coui.primaryContainer
    else -> coui.glassButtonSurface
  }
  val textTint = if (active) coui.primaryText else coui.labelPrimary
  val iconTint = if (active) coui.primaryText else coui.labelSecondary
  Row(
    modifier = modifier
      .defaultMinSize(minWidth = 60.dp, minHeight = 40.dp)
      .couiPressScale(pressed = pressed, pressedScale = 0.95f)
      .couiFloatingChromeShadow(isDark = coui.isDark, prominent = false)
      .clip(CircleShape)
      .background(bg, CircleShape)
      .couiLuminousRim(
        shape = CircleShape,
        topHighlight = if (active) coui.primary.copy(alpha = 0.35f)
        else if (coui.isDark) Color.White.copy(alpha = 0.34f) else Color.White,
        bottomHighlight = if (active) coui.primary.copy(alpha = 0.14f)
        else if (coui.isDark) Color.White.copy(alpha = 0.10f) else Color.White.copy(alpha = 0.65f),
        strokeWidth = 1.1.dp,
        innerGlowAlpha = if (coui.isDark) 0.03f else 0.14f,
        isDark = coui.isDark,
        outerHairline = false
      )
      .focusOutline(interaction, CircleShape)
      .clickable(
        interactionSource = interaction,
        indication = rememberCouiIndication(coui),
        role = Role.Button,
        onClick = onClick
      )
      .padding(horizontal = 14.dp, vertical = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(5.dp)
  ) {
    if (leadingIcon != null) {
      Icon(
        painter = painterResource(leadingIcon),
        contentDescription = null,
        tint = iconTint,
        modifier = Modifier.size(16.dp)
      )
    }
    Text(
      text = label,
      style = MaterialTheme.typography.labelLarge.copy(
        fontSize = 13.5.sp,
        fontWeight = FontWeight.Medium
      ),
      color = textTint,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
    if (trailingIcon != null) {
      Icon(
        painter = painterResource(trailingIcon),
        contentDescription = null,
        tint = iconTint,
        modifier = Modifier.size(14.dp)
      )
    }
  }
}

/**
 * Calibrated ColorOS 17 `COUISwitch` (`48.dp × 28.dp` soft plump track, `22.dp` white thumb,
 * `3.dp` inset, `1.3x` mid-flight stretch at 34.7% travel, spring toggle + drag support).
 */
@Composable
private fun CouiSwitch(
  checked: Boolean,
  onCheckedChange: ((Boolean) -> Unit)?,
  coui: CouiColors,
  enabled: Boolean,
  modifier: Modifier = Modifier
) {
  val trackWidth = 48.dp
  val trackHeight = 28.dp
  val thumbSize = 22.dp
  val thumbMargin = 3.dp
  val travel = trackWidth - thumbSize - thumbMargin * 2 // 20.dp
  val density = LocalDensity.current
  val travelPx = with(density) { travel.toPx() }
  val marginPx = with(density) { thumbMargin.toPx() }
  val thumbPx = with(density) { thumbSize.toPx() }
  val animate = motionEnabled()
  val scope = rememberCoroutineScope()

  val fraction = remember { Animatable(if (checked) 1f else 0f) }
  var isDragging by remember { mutableStateOf(false) }

  LaunchedEffect(checked) {
    if (!isDragging) {
      val target = if (checked) 1f else 0f
      if (animate) fraction.animateTo(target, CouiMotion.SwitchToggle)
      else fraction.snapTo(target)
    }
  }

  val interaction = remember { MutableInteractionSource() }
  val clickableMod = if (onCheckedChange != null) {
    Modifier
      .toggleable(
        value = checked,
        interactionSource = interaction,
        indication = rememberCouiIndication(coui),
        enabled = enabled,
        role = Role.Switch,
        onValueChange = onCheckedChange
      )
      .pointerInput(enabled, checked) {
        if (!enabled) return@pointerInput
        detectHorizontalDragGestures(
          onDragStart = { isDragging = true },
          onDragEnd = {
            isDragging = false
            val targetChecked = fraction.value >= 0.5f
            scope.launch {
              fraction.animateTo(if (targetChecked) 1f else 0f, CouiMotion.SwitchAttach)
            }
            if (targetChecked != checked) onCheckedChange(targetChecked)
          },
          onDragCancel = {
            isDragging = false
            scope.launch {
              fraction.animateTo(if (checked) 1f else 0f, CouiMotion.SwitchAttach)
            }
          },
          onHorizontalDrag = { change, dragAmount ->
            change.consume()
            if (travelPx > 0f) {
              val next = (fraction.value + dragAmount / travelPx).coerceIn(0f, 1f)
              scope.launch { fraction.snapTo(next) }
            }
          }
        )
      }
  } else {
    Modifier
  }

  val uncheckedTrack = if (enabled) {
    if (coui.isDark) Color(0x3DFFFFFF) else Color(0xFFD8DBDE)
  } else coui.container8
  val checkedTrack = if (enabled) coui.primary else coui.primaryDisabled
  val thumbColor = if (enabled) Color.White else Color.White.copy(alpha = 0.55f)

  Box(
    modifier = modifier
      .size(trackWidth, trackHeight)
      .clip(CircleShape)
      .then(clickableMod),
    contentAlignment = Alignment.CenterStart
  ) {
    val f = fraction.value.coerceIn(0f, 1f)
    val trackColor = lerp(uncheckedTrack, checkedTrack, f)
    val stretch = if (isDragging || !animate) 1f else CouiSpecs.switchThumbStretch(f)
    val stretchedWidth = thumbPx * stretch
    val offsetX = (marginPx + f * (travelPx - (stretchedWidth - thumbPx).coerceAtLeast(0f))).roundToInt()

    Box(
      modifier = Modifier
        .matchParentSize()
        .background(trackColor, CircleShape)
    )
    Box(
      modifier = Modifier
        .offset { IntOffset(offsetX, 0) }
        .width(with(density) { stretchedWidth.toDp() })
        .height(thumbSize)
        .then(
          if (enabled) Modifier.shadow(
            elevation = 2.dp,
            shape = CircleShape,
            ambientColor = Color.Black.copy(alpha = 0.16f),
            spotColor = Color.Black.copy(alpha = 0.20f)
          ) else Modifier
        )
        .background(thumbColor, CircleShape)
    )
  }
}

/**
 * Calibrated ColorOS 17 `COUIRadioButton` (`24.dp` viewport, `9.2/24` ring, `10/24` disc,
 * `6/24` center dot, `1 -> 1.08 -> 1` toggle pulse).
 */
@Composable
private fun CouiRadioButton(
  selected: Boolean,
  coui: CouiColors,
  modifier: Modifier = Modifier
) {
  val animate = motionEnabled()
  val selectProgress by animateFloatAsState(
    targetValue = if (selected) 1f else 0f,
    animationSpec = if (animate) tween(260, easing = CouiCheckEasing) else snap(),
    label = "couiRadioProgress"
  )
  val bounce = remember { Animatable(1f) }
  var first by remember { mutableStateOf(true) }
  LaunchedEffect(selected) {
    if (first) {
      first = false
      return@LaunchedEffect
    }
    if (!animate) return@LaunchedEffect
    bounce.snapTo(1f)
    bounce.animateTo(
      targetValue = 1f,
      animationSpec = keyframes {
        durationMillis = 280
        1.08f at 135 using CouiCheckEasing
      }
    )
  }

  Canvas(modifier = modifier.requiredSize(24.dp)) {
    val d = size.minDimension
    val scale = bounce.value
    val ringAlpha = (1f - selectProgress).coerceIn(0f, 1f)
    if (ringAlpha > 0.01f) {
      drawCircle(
        color = coui.labelTertiary,
        radius = d * (9.2f / 24f) * scale,
        style = Stroke(width = d * (1.4f / 24f) * scale),
        alpha = ringAlpha
      )
    }
    if (selectProgress > 0.01f) {
      drawCircle(
        color = coui.primary,
        radius = d * (10f / 24f) * scale,
        alpha = selectProgress
      )
      drawCircle(
        color = Color.White,
        radius = d * (4.6f / 24f) * selectProgress,
        alpha = selectProgress
      )
    }
  }
}

private val CouiCheckEasing = CubicBezierEasing(0.3f, 0f, 0.1f, 1f)
private val CouiLoadingTrimFirst = CubicBezierEasing(0.167f, 0.167f, 0.833f, 1f)
private val CouiLoadingTrimSecond = CubicBezierEasing(0.167f, 0f, 0.833f, 0.833f)
