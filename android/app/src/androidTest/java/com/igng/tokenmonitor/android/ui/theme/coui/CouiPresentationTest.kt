package com.igng.tokenmonitor.android.ui.theme.coui

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.ReduceMotionMode
import com.igng.tokenmonitor.android.data.local.ThemeMode
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.components.DailyTrendChart
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.DisplayFx
import com.igng.tokenmonitor.android.ui.components.LocalDisplayFx
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.SwitchRow
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.components.formatActiveTimeMs
import com.igng.tokenmonitor.android.ui.components.formatMoney
import com.igng.tokenmonitor.android.ui.components.formatTokens
import com.igng.tokenmonitor.android.ui.theme.DevicesPage
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

/** Exercise the real presentation. Run on pre-31, 31–33 and 34+ Android images. */
class CouiPresentationTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private fun show(
    width: Dp = 264.dp,
    fontScale: Float = 1f,
    mode: ThemeMode = ThemeMode.Light,
    motion: ReduceMotionMode = ReduceMotionMode.Reduced,
    content: @Composable () -> Unit
  ) {
    compose.setContent {
      val density = Density(LocalDensity.current.density, fontScale)
      CompositionLocalProvider(LocalDensity provides density) {
        JiranTheme(ThemeSeedId.Blue, mode, motion, COUI_STYLE_ID) {
          Box(Modifier.width(width)) { content() }
        }
      }
    }
  }

  private fun chart() = compose.onNodeWithContentDescription("日趋势，左右滑动查看日期")
  private fun reading() = chart().fetchSemanticsNode().config[SemanticsProperties.StateDescription]

  @Test fun cursorSurvivesLiveValuesAndCurrencyChangesAndFollowsAWindowAgain() {
    val first = HistoryDayDto("2026-12-10", tokens = 10.0, cost = 1.0)
    val second = HistoryDayDto("2026-12-11", tokens = 20.0, cost = 2.0)
    val third = HistoryDayDto("2026-12-12", tokens = 30.0, cost = 3.0)
    val days = mutableStateOf(listOf(first, second, third))
    val fx = mutableStateOf(DisplayFx())
    show {
      CompositionLocalProvider(LocalDisplayFx provides fx.value) {
        DailyTrendChart(days.value, TrendMetric.Dual)
      }
    }
    assertTrue(reading().startsWith(third.date))
    chart().performTouchInput { click(center) }
    assertTrue(reading().startsWith(second.date))
    assertTrue(reading().contains(formatMoney(2.0)))
    compose.runOnIdle {
      fx.value = DisplayFx("TWD", mapOf("TWD" to 30.0))
      days.value = listOf(second.copy(tokens = 23.0, cost = 2.5), third)
    }
    assertTrue(reading().startsWith(second.date))
    assertTrue(reading().contains(formatMoney(2.5, "TWD", 30.0)))
    assertTrue(reading().contains(formatTokens(23)))
    compose.onNodeWithText("回到最新").performClick()
    assertTrue(reading().startsWith(third.date))
    chart().performSemanticsAction(SemanticsActions.SetProgress) { assertTrue(it(0f)) }
    val next = third.copy(date = "2026-12-13")
    compose.runOnIdle { days.value = listOf(third, next) }
    assertTrue(reading().startsWith(next.date))
    compose.runOnIdle { days.value = listOf(second, third, next) }
    assertTrue(reading().startsWith(next.date))
  }

  @Test fun emptySingleMissingZeroAndKeyboardInspection() {
    val day = HistoryDayDto("2026-12-01", activeTimeMs = Double.NaN)
    val days = mutableStateOf(emptyList<HistoryDayDto>())
    show(fontScale = 1.6f, mode = ThemeMode.Dark) {
      // The shared chart host omits empty lists. Exercise the renderer's own empty state too.
      checkNotNull(couiStyle.presentation.dailyTrend)(days.value, TrendMetric.ActiveTime, Modifier)
    }
    compose.onNodeWithText("暂无日度数据").assertIsDisplayed()
    compose.runOnIdle { days.value = listOf(day) }
    val single = compose.onNodeWithContentDescription("日趋势").fetchSemanticsNode().config
    assertFalse(single.contains(SemanticsActions.SetProgress))
    assertTrue(single[SemanticsProperties.StateDescription].contains("暂无有效读数"))
    val zero = HistoryDayDto("2026-12-02")
    compose.runOnIdle { days.value = listOf(day, zero) }
    assertTrue(reading().contains("有效读数均为零"))
    val active = zero.copy(date = "2026-12-04", activeTimeMs = 3600000.0)
    compose.runOnIdle { days.value = listOf(day, zero, active) }
    assertTrue(reading().contains(formatActiveTimeMs(active.activeTimeMs)))
    chart().performSemanticsAction(SemanticsActions.RequestFocus)
    chart().performKeyInput { pressKey(Key.DirectionLeft) }
    assertTrue(reading().startsWith(zero.date))
    chart().performKeyInput { pressKey(Key.MoveHome) }
    assertTrue(reading().contains("当日暂无读数"))
    chart().performKeyInput { pressKey(Key.MoveEnd) }
    assertTrue(reading().startsWith(active.date))
  }

  @Test fun largeTypeWithCustomPeriodKeepsTheFirstPresetUnselected() {
    val options = listOf("今日", "昨天", "本周", "过去三十天")
    val selected = mutableStateOf(-1)
    show(width = 232.dp, fontScale = 1.8f) {
      OptionGroup(options, selected.value, { selected.value = it })
    }
    compose.onNodeWithText("今日").assertIsNotSelected().assertHeightIsAtLeast(48.dp)
    compose.onNode(hasScrollToIndexAction()).performScrollToIndex(options.lastIndex)
    compose.onNodeWithText(options.last()).performClick()
    compose.onNodeWithText(options.last()).assertIsSelected().assertIsDisplayed()
    compose.runOnIdle { selected.value = 0 }
    compose.onNodeWithText("今日").assertIsDisplayed().assertIsSelected()
  }

  @Test fun aLabelledSwitchHasOneOwnerAndDisabledSwitchesStayOff() {
    val checked = mutableStateOf(false)
    var calls = 0
    show {
      Column {
        SwitchRow(checked.value, {
          checked.value = it
          calls++
        }, label = "自动刷新", showLabel = true)
        SwitchRow(false, { fail("disabled") }, label = "禁用开关", enabled = false)
      }
    }
    compose.onNodeWithText("自动刷新").assertIsOff().performClick().assertIsOn()
    compose.onNodeWithText("自动刷新").performTouchInput {
      swipe(Offset(width - 14.dp.toPx(), center.y), Offset(width - 52.dp.toPx(), center.y))
    }
    compose.onNodeWithText("自动刷新").assertIsOff()
    compose.onNodeWithContentDescription("禁用开关").assertIsNotEnabled().assertIsOff()
    compose.runOnIdle { assertEquals(2, calls) }
  }

  @Test fun noIdMeansNoNavigationAndRefreshKeepsTheSelectedHostUsable() {
    val host = DeviceDto(deviceId = " a/b ", hostname = "长名称的工作站")
    val legacy = DeviceDto(hostname = "旧设备")
    val devices = mutableStateOf(emptyList<DeviceDto>())
    var opened: String? = null
    show(mode = ThemeMode.Dark) {
      checkNotNull(couiStyle.presentation.devices)(
        DevicesPage(devices.value, emptyList(), devices.value.isNotEmpty(), "a/b") { opened = it }
      )
    }
    compose.onNodeWithText("无设备").assertIsDisplayed()
    compose.runOnIdle { devices.value = listOf(host, legacy) }
    compose.onNodeWithText(host.hostname!!).assertIsSelected().performClick()
    compose.runOnIdle { assertEquals("a/b", opened) }
    compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(legacy.hostname!!))
    compose.onNodeWithText(legacy.hostname).assertHasNoClickAction()
  }

  @Test fun largeLabelsClearTheActionsAndAmountsStayBelowTheDeviceName() {
    val title = "这是一段很长的设备详情标题"
    val name = "带有长名称的开发工作站"
    val amount = formatTokens(123456789)
    show(width = 252.dp, fontScale = 1.6f) {
      Column {
        DetailBar(title, onBack = {}, onHome = {})
        DataRow(primary = name, trailingPrimary = amount, disclosure = true, onClick = {})
      }
    }
    val button = compose.onNodeWithContentDescription(compose.activity.getString(R.string.back))
    val heading = compose.onNodeWithText(title).getUnclippedBoundsInRoot()
    assertTrue(heading.top >= button.getUnclippedBoundsInRoot().bottom)
    val host = compose.onNodeWithText(name, useUnmergedTree = true).getUnclippedBoundsInRoot()
    val value = compose.onNodeWithText(amount, useUnmergedTree = true).getUnclippedBoundsInRoot()
    assertTrue(value.top >= host.bottom)
    assertTrue(value.right > value.left)
    assertTrue(value.right - value.left <= 252.dp)
  }

  @Test fun fullMotionPresetsCommitOneSelectionAndKeepTheHostInControl() {
    val selection = mutableStateOf(0)
    val changes = mutableListOf<Int>()
    show(motion = ReduceMotionMode.Full) {
      OptionGroup(listOf("今日", "本周", "本月"), selection.value, {
        changes.add(it)
        selection.value = it
      })
    }
    compose.onNodeWithText("本月").performTouchInput { click(center) }
    compose.onNodeWithText("本月").assertIsSelected()
    compose.runOnIdle {
      assertEquals(listOf(2), changes)
      selection.value = 1
    }
    compose.onNodeWithText("本周").assertIsSelected()
    compose.runOnIdle { assertEquals(listOf(2), changes) }
  }

  @Test fun compactBarClearsContentAndReleasesSpaceOnDetails() {
    val visible = mutableStateOf(true)
    var selected = ""
    var bottom = 0.dp
    show(width = 320.dp, fontScale = 1.5f) {
      CouiFloatingNavigationScaffold("overview", visible.value, { selected = it.route }) {
        val clearance = LocalCouiBottomClearance.current
        SideEffect { bottom = clearance }
      }
    }
    Destinations.all.forEach {
      compose.onNodeWithText(it.label(compose.activity.resources)).assertWidthIsAtLeast(48.dp).assertHeightIsAtLeast(48.dp)
    }
    compose.onNodeWithText("设备").performClick()
    compose.runOnIdle {
      assertEquals("devices", selected)
      assertTrue(bottom >= 48.dp)
      visible.value = false
    }
    compose.onNodeWithText("设备").assertDoesNotExist()
    compose.runOnIdle { assertEquals(0.dp, bottom) }
  }

  @Test fun onlyThreeNavigationGlyphsHaveCouiOverrides() {
    val changed = Destinations.all.filter { couiNavigationIcon(it) != it.icon }
    assertEquals(listOf("analytics", "accounts", "more"), changed.map { it.route })
    assertEquals(3, changed.map { couiNavigationIcon(it) }.distinct().size)
  }
}
