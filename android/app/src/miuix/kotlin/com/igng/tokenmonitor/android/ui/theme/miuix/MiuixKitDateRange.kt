package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.local.HapticsMode
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.haptics.LocalHapticsMode
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.math.roundToInt
import top.yukonga.miuix.kmp.basic.NumberPicker
import top.yukonga.miuix.kmp.basic.NumberPickerDefaults
import top.yukonga.miuix.kmp.basic.Text

@Composable
internal fun MiuixDateRange(
  today: LocalDate, zoneLabel: String, initialStartDate: LocalDate, initialEndDate: LocalDate,
  initialStartHour: Int, initialEndHour: Int, onDismiss: () -> Unit,
  onConfirm: (LocalDate, LocalDate, Int, Int) -> Unit
) {
  var from by rememberSaveable(zoneLabel) { mutableStateOf(initialStartDate.atTime(initialStartHour.coerceIn(0, 23), 0)) }
  var to by rememberSaveable(zoneLabel) { mutableStateOf(initialEndDate.atTime(initialEndHour.coerceIn(0, 23), 0)) }
  var endpoint by rememberSaveable { mutableIntStateOf(0) }
  var preset by remember { mutableIntStateOf(0) }
  val valid = from <= to
  val colors = MaterialTheme.colorScheme
  val type = MaterialTheme.typography
  FormDialog(
    onDismiss, title = "自定义范围", subtitle = "报告时区 · $zoneLabel",
    confirmText = "应用", dismissText = "取消",
    onConfirm = if (valid) ({ onConfirm(from.toLocalDate(), to.toLocalDate(), from.hour, to.hour) }) else null
  ) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
      listOf("今日" to today, "近 7 日" to today.minusDays(6), "本月" to today.withDayOfMonth(1)).forEach { (text, date) ->
        ActionButton(text, {
          preset++
          from = date.atStartOfDay()
          to = today.atTime(23, 0)
        }, variant = ActionStyle.Quiet)
      }
    }
    OptionGroup(listOf("开始", "结束"), endpoint, { endpoint = it })
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
      listOf(from, to).forEachIndexed { index, value ->
        val title = if (index == 0) "开始" else "结束"
        Text("$title · ${value.toLocalDate()}  ${value.toLocalTime()}", style = type.bodyMedium,
          color = if (index == endpoint) colors.primary else colors.onSurfaceVariant)
      }
      Text(if (valid) "含结束小时" else "请选择有效的起止时间", style = type.bodySmall,
        color = if (valid) colors.onSurfaceVariant else colors.error)
    }
    // Disposing the old wheels cancels unfinished flings when applying a preset or
    // moving between endpoints.
    key(endpoint, preset) {
      val first = endpoint == 0
      val value = if (first) from else to
      BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = if (maxWidth < 220.dp * LocalDensity.current.fontScale) 2 else 4
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          MiuixRangeField.entries.chunked(columns).forEach { fields ->
            Row(Modifier.fillMaxWidth()) {
              fields.forEach { field ->
                val weight = if (field == MiuixRangeField.Year && columns == 4) 1.4f else 1f
                RangeWheel(field, value, Modifier.weight(weight)) { number ->
                  if (first) from = field.update(from, number) else to = field.update(to, number)
                }
              }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun RangeWheel(field: MiuixRangeField, value: LocalDateTime, modifier: Modifier, change: (Int) -> Unit) {
  val colors = MaterialTheme.colorScheme
  val type = MaterialTheme.typography
  val current = field.read(value)
  val limits = field.range(value)
  val label = field.label
  val input = remember { MutableInteractionSource() }
  val shape = MaterialTheme.shapes.small
  Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
    Text(label, color = colors.onSurfaceVariant, style = type.labelMedium)
    if (motionEnabled()) {
      // The kit wheel handles dragging and inertia. Add the missing adjustable and keyboard
      // actions in the wrapper so assistive technologies hear one value per calendar field.
      val height = maxOf(44.dp, with(LocalDensity.current) { type.titleMedium.lineHeight.toDp() + 10.dp })
      Box(
        Modifier.fillMaxWidth().focusOutline(input, shape)
          .onPreviewKeyEvent {
            val delta = when (it.key) {
              Key.DirectionUp -> -1
              Key.DirectionDown -> 1
              else -> return@onPreviewKeyEvent false
            }
            if (it.type == KeyEventType.KeyDown) change(current + delta)
            true
          }
          .focusable(interactionSource = input)
          .clearAndSetSemantics {
            contentDescription = label
            stateDescription = "$current$label"
            progressBarRangeInfo = ProgressBarRangeInfo(
              current.toFloat(), limits.first.toFloat()..limits.last.toFloat(), limits.last - limits.first - 1
            )
            setProgress { requested ->
              if (!requested.isFinite()) return@setProgress false
              val next = requested.roundToInt().coerceIn(limits)
              if (next != current) change(next)
              next != current
            }
          },
        contentAlignment = Alignment.Center
      ) {
        Spacer(Modifier.fillMaxWidth().height(height).background(colors.surfaceContainer, shape))
        val haptic = if (LocalHapticsMode.current == HapticsMode.Off) silentFeedback else LocalHapticFeedback.current
        CompositionLocalProvider(LocalHapticFeedback provides haptic) {
          NumberPicker(
            value = current, range = limits, onValueChange = change,
            visibleItemCount = 3, itemHeight = height, textStyle = type.titleMedium,
            colors = NumberPickerDefaults.colors(selectedTextColor = colors.onSurface, unselectedTextColor = colors.onSurfaceVariant)
          )
        }
      }
    } else {
      // The wheel's decay and snap are hardcoded. Offer discrete steps in reduced motion.
      IconAction(Symbols.ChevronUp, "减少$label", { change(current - 1) }, enabled = current > limits.first)
      Text("$current", style = type.titleMedium, color = colors.onSurface)
      IconAction(Symbols.ChevronDown, "增加$label", { change(current + 1) }, enabled = current < limits.last)
    }
  }
}
