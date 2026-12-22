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
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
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
import androidx.compose.runtime.rememberUpdatedState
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
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.DisclosureChevron
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.itos.coui.layout.Item as KitItem
import com.itos.coui.segmentbutton.CouiSegmentedControlDefaults
import com.itos.coui.text.CouiTextKind
import com.itos.coui.text.Text as KitText
import kotlin.math.abs
import kotlin.math.roundToInt

/** The installed presentation always supplies the same palette to the app and kit providers. */
internal object CouiComponents : MaterialComponents() {

  @Composable
  private fun couiColors() = checkNotNull(LocalCouiColors.current)

  /** Kit buttons own press tracking. The static path keeps a 48 dp target without rebound. */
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
    if (enabled && LocalCouiInToolbarSurface.current && variant == ActionStyle.Quiet) {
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && motionEnabled()) {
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
    val horizontalPad = if (variant == ActionStyle.Quiet) 10.dp else 12.dp

    val base = modifier
      .then(if (filledWidth) Modifier.fillMaxWidth() else Modifier)
      .couiPressScale(pressed = pressed, enabled = enabled, pressedScale = 0.96f)
      .defaultMinSize(minWidth = TouchMin, minHeight = TouchMin)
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
          maxLines = 2,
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
    if (LocalCouiInToolbarSurface.current && motionEnabled()) {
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
    val resolvedTint = if (active) tint else coui.labelTertiary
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

  /** Match the kit geometry and let the enclosing row own the only click and label. */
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
    val useKit = motionEnabled()
    if (!showLabel) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && useKit) {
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
          .focusOutline(interaction, CouiShapes.InnerTile)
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && useKit) {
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
            onDragCheckedChange = onCheckedChange,
            coui = coui,
            enabled = enabled
          )
        }
      }
    }
  }

  /** Use the kit field where available. Keep error and password semantics on the fallback. */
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
        modifier = Modifier.semantics {
          if (label.isNotBlank()) contentDescription = label
          if (errorText != null) error(errorText)
        },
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
          keyboardType = if (isPassword) KeyboardType.Password else keyboardType,
          autoCorrectEnabled = if (isPassword) false else null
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
              (LocalDensity.current.fontScale > 1.25f || maxOf(confirmText.length, dismissText.length) > 5)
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
   * COUI 17 `COUILoadingView`: spinning arc over `secondaryTint` ring track whose sweep
   * pulses `60° -> 120° -> 60°` over a 1000ms revolution.
   */
  @Composable
  override fun Busy(
    modifier: Modifier,
    size: Dp,
    strokeWidth: Dp,
    color: Color
  ) {
    val coui = couiColors()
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
    val cycle by transition.animateFloat(
      initialValue = 0f,
      targetValue = 360f,
      animationSpec = infiniteRepeatable(
        animation = tween(durationMillis = 1000, easing = LinearEasing),
        repeatMode = RepeatMode.Restart
      ),
      label = "couiLoadingCycle"
    )
    val trackColor = color.copy(alpha = if (coui.isDark) 0.24f else 0.16f)
    Canvas(
      modifier = modifier
        .semantics { progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate }
        .size(size)
    ) {
      val strokePx = maxOf(strokeWidth.toPx(), 2.2.dp.toPx())
      val inset = strokePx / 2f
      val arcSize = Size(this.size.width - strokePx, this.size.height - strokePx)
      drawCircle(
        color = trackColor,
        radius = (this.size.minDimension - strokePx) / 2f,
        style = Stroke(width = strokePx)
      )
      val sweep = (2f - abs(180f - cycle) / 180f) * 60f
      drawArc(
        color = color,
        startAngle = cycle - 30f - 90f,
        sweepAngle = sweep,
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
    if (!fraction.isFinite()) {
      Text("—", modifier.semantics { contentDescription = "暂无读数" }, color = coui.labelSecondary)
      return
    }
    val clamped = fraction.coerceIn(0f, 1f)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      CouiKitProgressBar(fraction = clamped, coui = coui, modifier = modifier)
      return
    }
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

  /** The row owns selection. The radio indicator is decorative. */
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
    val row = modifier.fillMaxWidth()
      .clip(CouiShapes.InnerTile)
      .focusOutline(interaction, CouiShapes.InnerTile)
      .selectable(
        selected = selected, interactionSource = interaction, indication = rememberCouiIndication(coui),
        role = Role.RadioButton, onClick = onSelect
      )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // KitItem owns the spacing. Only the outer selectable installs a click action.
      KitItem(
        modifier = row,
        icon = leading,
        iconSize = 28.dp,
        summary = if (description.isNullOrBlank()) null else ({
          KitText(text = description, kind = CouiTextKind.ItemSummary, color = coui.labelSecondary)
        }),
        trailing = {
          if (motionEnabled()) CouiKitRadioButton(selected, modifier = Modifier.padding(start = 12.dp))
          else CouiRadioButton(selected, coui, Modifier.padding(start = 12.dp))
        }
      ) {
        KitText(text = label, kind = CouiTextKind.ItemTitle, color = coui.labelPrimary)
      }
    } else {
      Row(
        row.heightIn(min = TouchMin).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
      ) {
        leading?.invoke()
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          Text(label, style = MaterialTheme.typography.titleMedium, color = coui.labelPrimary)
          if (!description.isNullOrBlank()) {
            Text(description, style = MaterialTheme.typography.bodySmall, color = coui.labelSecondary)
          }
        }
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
      val density = LocalDensity.current
      val measurer = rememberTextMeasurer()
      val useKit = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && selectedIndex in options.indices && motionEnabled()
      val style = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && useKit) {
        CouiSegmentedControlDefaults.textStyle()
      } else MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
      val requiredWidth = remember(options, measurer, density, style, useKit) {
        with(density) {
          val widths = options.map {
            maxOf(52.dp.toPx(), measurer.measure(it, style, maxLines = 1).size.width + 24.dp.toPx())
          }
          // The kit distributes spare space to wider labels. The fallback gives each equal width.
          (if (useKit) widths.sum() else widths.max() * widths.size) + 8.dp.toPx()
        }
      }
      if (scrollable || density.fontScale > 1.4f || requiredWidth > constraints.maxWidth) {
        CouiChipStrip(options, selectedIndex, onSelect, coui, Role.RadioButton, PaddingValues(vertical = 4.dp))
      } else {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && useKit) {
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
        val trackHeight = TouchMin + trackPad * 2
        val innerWidth = (maxWidth - trackPad * 2).coerceAtLeast(1.dp)
        val segmentWidth = innerWidth / options.size
        val indicatorOffset by animateDpAsState(
          targetValue = segmentWidth * safeSelected,
          animationSpec = if (motionEnabled()) CouiMotion.SegmentIndicatorDp else snap(),
          label = "couiSegmentOffset"
        )
        val trackColor = if (coui.isDark) Color(0x1FFFFFFF) else Color(0x0F000000)
        val indicatorColor = if (coui.isDark) Color(0x38FFFFFF) else Color(0xEBFFFFFF)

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
                  color = Color.Black.copy(alpha = if (coui.isDark) 0.28f else 0.08f),
                  blurRadius = 7.dp,
                  offsetY = 2.dp
                )
                .clip(CircleShape)
                .background(indicatorColor)
                .couiLuminousRim(
                  shape = CircleShape,
                  topHighlight = coui.rimHighlightTop.copy(alpha = if (coui.isDark) 0.28f else 0.95f),
                  bottomHighlight = coui.rimHighlightBottom,
                  strokeWidth = 0.85.dp,
                  innerGlowAlpha = if (coui.isDark) 0.02f else 0.08f,
                  isDark = coui.isDark,
                  outerHairline = false
                )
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
                  .focusOutline(interaction, CircleShape)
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
                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && motionEnabled()) {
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
   * (inferred from the Clock and Settings UI).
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
      modifier.fillMaxWidth().background(barBg)
        .then(if (fullBleedTop) Modifier.statusBarsPadding() else Modifier)
    ) {
      CouiDetailContent(title, subtitle, coui, onBack, onHome, actions)
      if (isScrolled) {
        HorizontalDivider(thickness = couiHairlineThickness(), color = coui.hairlineDivider)
      }
    }
  }

  /** Grouped list geometry is inferred from the Settings UI. Keep report values visible on phones. */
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
    val rowBg = if (selected) coui.primaryContainer else coui.cardBackground
    val interaction = remember { MutableInteractionSource() }
    val indication = rememberCouiIndication(coui)

    val base = modifier
      .fillMaxWidth()
      .clip(shape)
      .background(rowBg)
      .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)

    val interactive = when {
      onLongClick != null && onClick != null -> base.focusOutline(interaction, shape).combinedClickable(
        interactionSource = interaction,
        indication = indication,
        role = Role.Button,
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
          .heightIn(min = 54.dp + extraTop + extraBottom)
          .padding(
            start = horizontalPad,
            end = horizontalPad,
            top = 12.dp + extraTop,
            bottom = 12.dp + extraBottom
          ),
        contentAlignment = Alignment.CenterStart
      ) {
        val hasNumbers = trailingPrimary != null || trailingSecondary != null
        val stack = stackRowDetails(maxWidth.value, LocalDensity.current.fontScale, leading != null, disclosure) ||
          (hasNumbers && trailing != null)
        val figures: @Composable () -> Unit = {
          val primaryStyle = MaterialTheme.typography.titleSmall.copy(fontFeatureSettings = "tnum")
          val secondaryStyle = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum")
          if (stack) {
            FlowRow(
              Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.spacedBy(10.dp),
              verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
              if (trailingPrimary != null) Text(trailingPrimary, style = primaryStyle, color = coui.primaryText)
              if (trailingSecondary != null) Text(trailingSecondary, style = secondaryStyle, color = coui.labelSecondary)
            }
          } else {
            Column(horizontalAlignment = Alignment.End) {
              if (trailingPrimary != null) Text(trailingPrimary, style = primaryStyle, color = coui.labelPrimary)
              if (trailingSecondary != null) Text(trailingSecondary, style = secondaryStyle, color = coui.labelSecondary)
            }
          }
        }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
          ) {
            leading?.invoke()
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
              Text(
                primary, style = MaterialTheme.typography.titleMedium, color = coui.labelPrimary,
                maxLines = if (stack) 3 else 2, overflow = TextOverflow.Ellipsis
              )
              if (!secondary.isNullOrBlank()) {
                Text(secondary, style = MaterialTheme.typography.bodySmall, color = coui.labelSecondary)
              }
              if (!tertiary.isNullOrBlank()) {
                Text(tertiary, style = MaterialTheme.typography.labelMedium, color = coui.labelSecondary)
              }
            }
            if (!stack && hasNumbers) {
              Box(Modifier.widthIn(max = this@BoxWithConstraints.maxWidth * .4f)) { figures() }
            }
            if (!stack) trailing?.invoke()
            if (disclosure) DisclosureChevron(Modifier.size(18.dp), tintOverride = coui.labelSecondary)
          }
          if (stack) {
            if (hasNumbers) figures()
            trailing?.invoke()
          }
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
      selectedIndex in options.indices && motionEnabled() && LocalDensity.current.fontScale <= 1.4f &&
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
    CouiChipStrip(
      options, selectedIndex, onSelect, coui, Role.Tab,
      PaddingValues(horizontal = sidePad, vertical = 8.dp), modifier
    )
  }

  /** Keep the reading surface opaque so nested content does not accumulate translucent fills. */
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

/** Reveal a whole tab even when adjacent labels have very different widths. */
@Composable
private fun CouiChipStrip(
  options: List<String>,
  selectedIndex: Int,
  onSelect: (Int) -> Unit,
  colors: CouiColors,
  role: Role,
  padding: PaddingValues,
  modifier: Modifier = Modifier
) {
  val state = rememberLazyListState(initialFirstVisibleItemIndex = selectedIndex.coerceIn(options.indices))
  val animate = motionEnabled()
  val fontScale = LocalDensity.current.fontScale
  LaunchedEffect(options, selectedIndex, state.layoutInfo.viewportSize.width, fontScale, animate) {
    if (selectedIndex !in options.indices) return@LaunchedEffect
    val info = state.layoutInfo
    val item = info.visibleItemsInfo.firstOrNull { it.index == selectedIndex }
    if (item == null || item.offset < 0 || item.offset + item.size > info.viewportEndOffset - info.afterContentPadding) {
      if (animate && item != null) state.animateScrollToItem(selectedIndex)
      else state.scrollToItem(selectedIndex)
    }
  }
  LazyRow(
    state = state,
    modifier = modifier.fillMaxWidth().selectableGroup(),
    contentPadding = padding,
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalAlignment = Alignment.CenterVertically
  ) {
    itemsIndexed(options) { index, text ->
      CouiChipTab(
        text = text, selected = index == selectedIndex, coui = colors, role = role,
        onClick = { if (index != selectedIndex) onSelect(index) }
      )
    }
  }
}

/** Large type and compatibility path. Highlight the selection without a second glass layer. */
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
    targetValue = if (selected) coui.primaryContainer else coui.container4,
    animationSpec = if (animate) tween(160) else snap(),
    label = "couiChipBg"
  )
  val fg by animateColorAsState(
    targetValue = if (selected) coui.primaryText else coui.labelSecondary,
    animationSpec = if (animate) tween(160) else snap(),
    label = "couiChipFg"
  )
  Box(
    modifier = modifier
      .defaultMinSize(minWidth = 54.dp, minHeight = TouchMin)
      .couiPressScale(pressed = pressed, pressedScale = 0.95f)
      .clip(CircleShape)
      .background(bg, CircleShape)
      .focusOutline(interaction, CircleShape)
      .selectable(
        selected = selected,
        interactionSource = interaction,
        indication = rememberCouiIndication(coui),
        role = role,
        onClick = onClick
      )
      .padding(horizontal = 15.dp, vertical = 6.dp),
    contentAlignment = Alignment.Center
  ) {
    Text(
      text = text,
      style = MaterialTheme.typography.labelLarge.copy(
        fontSize = 14.sp,
        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium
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
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && motionEnabled() &&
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
      .defaultMinSize(minWidth = 60.dp, minHeight = TouchMin)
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

/** API 26–30 and reduced motion. Keep drag preview local until release. */
@Composable
private fun CouiSwitch(
  checked: Boolean,
  onCheckedChange: ((Boolean) -> Unit)?,
  coui: CouiColors,
  enabled: Boolean,
  modifier: Modifier = Modifier,
  onDragCheckedChange: ((Boolean) -> Unit)? = onCheckedChange
) {
  val density = LocalDensity.current
  val travelPx = with(density) { 20.dp.toPx() }
  val marginPx = with(density) { 3.dp.toPx() }
  val thumbSize = 18.dp
  val thumbPx = with(density) { thumbSize.toPx() }
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  val animate = motionEnabled()
  val commit by rememberUpdatedState(onDragCheckedChange)
  val target = if (checked) 1f else 0f
  var draft by remember(checked, enabled) { mutableStateOf<Float?>(null) }
  val progress by animateFloatAsState(
    targetValue = draft ?: target,
    animationSpec = if (animate && draft == null) CouiMotion.SwitchToggle else snap(),
    label = "couiSwitch"
  )
  val interaction = remember { MutableInteractionSource() }
  val tap = if (onCheckedChange == null) Modifier else Modifier
    .focusOutline(interaction, CircleShape)
    .toggleable(
      value = checked,
      interactionSource = interaction,
      indication = rememberCouiIndication(coui),
      enabled = enabled,
      role = Role.Switch,
      onValueChange = onCheckedChange
    )
  val drag = if (!enabled || onDragCheckedChange == null) Modifier else Modifier
    .pointerInput(checked, rtl, travelPx) {
      try {
        detectHorizontalDragGestures(
          onDragStart = { draft = progress.coerceIn(0f, 1f) },
          onDragEnd = {
            val next = (draft ?: target) >= .5f
            draft = null
            if (next != checked) commit?.invoke(next)
          },
          onDragCancel = { draft = null }
        ) { change, delta ->
          change.consume()
          draft = ((draft ?: target) + (if (rtl) -delta else delta) / travelPx).coerceIn(0f, 1f)
        }
      } finally {
        draft = null
      }
    }

  val uncheckedTrack = if (enabled) coui.controlsTrack else coui.container8
  val checkedTrack = if (enabled) coui.primary else coui.primaryDisabled
  val thumbColor = if (enabled) Color.White else Color.White.copy(alpha = 0.55f)
  Box(
    modifier = modifier.then(tap).then(drag)
      .sizeIn(minWidth = TouchMin, minHeight = TouchMin)
      .wrapContentSize()
      .size(44.dp, 24.dp)
      .clip(CircleShape),
    contentAlignment = Alignment.CenterStart
  ) {
    val f = (draft ?: progress).coerceIn(0f, 1f)
    val trackColor = lerp(uncheckedTrack, checkedTrack, f)
    val stretch = if (draft != null || !animate) 1f else CouiSpecs.switchThumbStretch(f)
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

/** Radio indicator for the compatibility and reduced-motion paths. */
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
