@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.igng.tokenmonitor.android.ui.components

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.*
import com.igng.tokenmonitor.android.ui.theme.*

import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.igng.tokenmonitor.android.data.model.FleetCalendar
import java.time.LocalDate
import java.time.Instant
import java.time.ZoneOffset

// Material calendar values represent UTC midnights. Never reinterpret one in the phone's zone.
private fun LocalDate.midnight() = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
private fun Long.date() = Instant.ofEpochMilli(this).atZone(ZoneOffset.UTC).toLocalDate()

@Composable
fun DateTimeRangePickerDialog(
  onDismiss: () -> Unit,
  onConfirm: (LocalDate, LocalDate, Int, Int) -> Unit,
  initialStartDate: LocalDate? = null, initialEndDate: LocalDate? = null,
  initialStartHour: Int? = null, initialEndHour: Int? = null, fleetTimeZone: String? = null
) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val today = FleetCalendar.today(fleetTimeZone)
  val pages = LocalComponentStyle.current.presentation.pages
  if (pages != null) return pages.DateRange(
    today, FleetCalendar.zoneId(fleetTimeZone).toString(),
    initialStartDate ?: today, initialEndDate ?: initialStartDate ?: today,
    initialStartHour ?: 0, initialEndHour ?: 23, onDismiss, onConfirm
  )
  if (coui != null && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
    com.igng.tokenmonitor.android.ui.theme.coui.CouiKitDateTimeRangeDialog(
      today = today,
      zoneLabel = FleetCalendar.zoneId(fleetTimeZone).toString(),
      initialStartDate = initialStartDate ?: today,
      initialEndDate = initialEndDate ?: initialStartDate ?: today,
      initialStartHour = initialStartHour ?: 0,
      initialEndHour = initialEndHour ?: 23,
      coui = coui,
      onDismiss = onDismiss,
      onConfirm = onConfirm
    )
    return
  }
  val calendar = rememberDateRangePickerState(
    initialSelectedStartDateMillis = (initialStartDate ?: today).midnight(),
    initialSelectedEndDateMillis = (initialEndDate ?: today).midnight()
  )
  var start by rememberSaveable { mutableIntStateOf(initialStartHour ?: 0) }
  var end by rememberSaveable { mutableIntStateOf(initialEndHour ?: 23) }
  val from = calendar.selectedStartDateMillis?.date()
  val to = calendar.selectedEndDateMillis?.date() ?: from
  val valid = from != null && to != null && (from < to || (from == to && start <= end))
  Dialog(onDismiss, DialogProperties(usePlatformDefaultWidth = false)) {
    Surface(Modifier.safeDrawingPadding().imePadding().widthIn(max = 540.dp).fillMaxWidth()
      .heightIn(max = 780.dp), shape = MaterialTheme.shapes.extraLarge) {
      Column(Modifier.verticalScroll(rememberScrollState()).padding(12.dp)) {
        Text("自定义范围", style = MaterialTheme.typography.titleLargeEmphasized)
        Text("报告时区 · " + FleetCalendar.zoneId(fleetTimeZone), style = MaterialTheme.typography.bodySmall)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          listOf("今日" to today, "近 7 日" to today.minusDays(6), "本月" to today.withDayOfMonth(1)).forEach { (text, date) ->
            AssistChip(onClick = {
              calendar.setSelection(date.midnight(), today.midnight())
              calendar.displayedMonthMillis = date.midnight()
              start = 0
              end = 23
            }, label = { Text(text) })
          }
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
          val space = maxWidth
          val calendarWidth = maxOf(space, if (LocalDensity.current.fontScale > 1.6f) 364.dp else 288.dp)
          Box(Modifier.horizontalScroll(rememberScrollState())) {
            DateRangePicker(calendar, Modifier.width(calendarWidth).height(388.dp), title = null, headline = null)
          }
        }
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
          HourChoice("开始", start) { start = it }
          HourChoice("结束", end) { end = it }
        }
        Text(if (valid) "$from 至 $to · 含结束小时" else "请选择有效的起止时间",
          style = MaterialTheme.typography.bodySmall, color = if (valid) LocalContentColor.current else MaterialTheme.colorScheme.error)
        Row(Modifier.align(Alignment.End)) {
          TextButton(onDismiss) { Text("取消") }
          Button({ if (from != null && to != null) onConfirm(from, to, start, end) }, enabled = valid) { Text("应用") }
        }
      }
    }
  }
}

@Composable
private fun HourChoice(title: String, hour: Int, select: (Int) -> Unit) {
  var open by rememberSaveable { mutableStateOf(false) }
  Box {
    OutlinedButton({ open = true }) { Text("$title %02d:00".format(hour)) }
    val scroll = rememberScrollState()
    DropdownMenu(expanded = open, onDismissRequest = { open = false }, scrollState = scroll,
      modifier = Modifier.heightIn(max = 320.dp)) {
      val itemHeight = with(LocalDensity.current) { 48.dp.roundToPx() }
      LaunchedEffect(hour) { scroll.scrollTo((hour - 2).coerceAtLeast(0) * itemHeight) }
      for (value in 0..23) {
        DropdownMenuItem(text = { Text("%02d:00".format(value)) },
          trailingIcon = if (value == hour) { { Icon(painterResource(Symbols.Checkmark), "已选") } } else null,
          onClick = { select(value); open = false })
      }
    }
  }
}
