package com.igng.tokenmonitor.android.ui.components

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.haptics.*
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitCircleIconButton
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitMenu
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitSegmentedControl
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiPressScale
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiIndication

@Composable
fun PeriodSelector(
  period: AnalyticsPeriodKind, ranges: Boolean, onSelect: (AnalyticsPeriodKind) -> Unit,
  modifier: Modifier = Modifier
) {
  val coui = LocalCouiColors.current
  val feedback = rememberAppHaptics()
  var open by rememberSaveable { mutableStateOf(false) }
  val choices = listOf("今日", "昨日", "本周", "本月", "全部", "自定义")
  val quick = if (ranges) listOf(0, 2, 3) else listOf(0, 3, 4)
  val isCustomSelection = period.ordinal !in quick
  fun select(index: Int) {
    open = false
    feedback.perform(HapticEvent.Selection)
    onSelect(AnalyticsPeriodKind.entries[index])
  }
  Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(if (coui != null) 8.dp else 6.dp)) {
    val quickIndex = quick.indexOf(period.ordinal)
    if (coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && quickIndex >= 0) {
      // Page-canvas SegmentedControl uses COUI-Kit frosted mode on API 34+ (matching
      // COUI-Demo FloatingSegmentedSamples) while staying crisp and borderless.
      CouiKitSegmentedControl(
        options = quick.map { choices[it] },
        selectedIndex = quickIndex,
        onSelect = { select(quick[it]) },
        dark = coui.isDark,
        frosted = true,
        pageBackground = coui.pageBackground,
        modifier = Modifier.weight(1f)
      )
    } else {
      OptionGroup(quick.map { choices[it] }, quickIndex,
        { select(quick[it]) }, Modifier.weight(1f))
    }
    if (ranges) Box {
      if (coui != null) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          CouiKitCircleIconButton(
            icon = Symbols.Calendar,
            contentDescription = "更多时间范围 · " + choices[period.ordinal],
            onClick = { open = true },
            coui = coui,
            active = isCustomSelection,
            size = 40.dp
          )
        } else {
          val interaction = remember { MutableInteractionSource() }
          val pressed by interaction.collectIsPressedAsState()
          val bg = when {
            isCustomSelection -> coui.primaryContainer
            coui.isDark -> Color(0x1FFFFFFF)
            else -> Color(0x0F000000)
          }
          Box(
            modifier = Modifier
              .size(40.dp)
              .couiPressScale(pressed = pressed, pressedScale = 0.93f)
              .clip(CircleShape)
              .background(bg, CircleShape)
              .focusOutline(interaction, CircleShape)
              .clickable(
                interactionSource = interaction,
                indication = rememberCouiIndication(coui),
                role = Role.Button,
                onClick = { open = true }
              ),
            contentAlignment = Alignment.Center
          ) {
            Icon(
              painterResource(Symbols.Calendar),
              "更多时间范围 · " + choices[period.ordinal],
              modifier = Modifier.size(19.dp),
              tint = if (isCustomSelection) coui.primaryText else coui.labelPrimary
            )
          }
        }
      } else {
        FilledTonalIconButton({ open = true }) {
          Icon(painterResource(Symbols.Calendar), "更多时间范围 · " + choices[period.ordinal])
        }
      }
      if (coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        CouiKitMenu(
          expanded = open,
          onDismissRequest = { open = false },
          options = choices.mapIndexed { index, text -> index to text },
          selected = period.ordinal,
          onSelect = ::select,
          coui = coui
        )
      } else {
        DropdownMenu(
          expanded = open,
          onDismissRequest = { open = false },
          containerColor = coui?.surfacePanel ?: MenuDefaults.containerColor,
          shape = if (coui != null) com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile else MenuDefaults.shape
        ) {
          choices.forEachIndexed { index, text ->
            val active = period.ordinal == index
            DropdownMenuItem(
              text = {
                Text(
                  text,
                  color = if (coui != null && active) coui.primaryText else Color.Unspecified
                )
              },
              trailingIcon = if (active) {
                {
                  Icon(
                    painterResource(Symbols.Checkmark),
                    null,
                    tint = coui?.primary ?: LocalContentColor.current
                  )
                }
              } else null,
              onClick = { select(index) }
            )
          }
        }
      }
    }
  }
}
