package com.igng.tokenmonitor.android.ui.theme.m3e

import android.os.Build
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.core.graphics.Insets
import androidx.core.view.WindowInsetsCompat
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.AdaptiveNavigation
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.Destinations
import com.igng.tokenmonitor.android.ui.analytics.ModelSort
import com.igng.tokenmonitor.android.ui.analytics.buildModelRows
import com.igng.tokenmonitor.android.ui.analytics.modelWorkspaceItems
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.devices.DeviceDetailScreen
import com.igng.tokenmonitor.android.ui.devices.DevicesScreen
import com.igng.tokenmonitor.android.ui.more.StatusScreen
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import com.igng.tokenmonitor.android.ui.theme.LocalDarkTheme
import com.igng.tokenmonitor.android.ui.theme.chartPalette
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import com.igng.tokenmonitor.android.ui.theme.staticScheme
import java.text.NumberFormat
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalTestApi::class)
class MaterialReadingTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private fun largeDarkPage(content: @Composable () -> Unit) {
    compose.setContent {
      DeviceConfigurationOverride(
        DeviceConfigurationOverride.ForcedSize(DpSize(320.dp, 800.dp)) then DeviceConfigurationOverride.FontScale(2f)
      ) {
        JiranTheme(ThemeSeedId.Indigo, ThemeMode.Dark, ReduceMotionMode.Reduced) {
          check(!motionEnabled() && MaterialTheme.motionScheme === ReducedMotionScheme)
          content()
        }
      }
    }
  }

  private fun assertReadable(text: String) {
    val layouts = mutableListOf<TextLayoutResult>()
    compose.onNodeWithText(text, useUnmergedTree = true)
      .assertIsDisplayed().performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
    assertFalse(text, layouts.single().hasVisualOverflow)
  }

  @Test fun unselectedDaysStayReadableAcrossSeedsAndElevations() {
    compose.setContent {
      for (dark in listOf(false, true)) {
        CompositionLocalProvider(LocalDarkTheme provides dark) {
          val palette = chartPalette
          for (seed in ThemeSeedId.entries) {
            val colors = staticScheme(seed, dark)
            for (ink in listOf(colors.primary, palette[1], palette[2])) {
              val mark = unselectedBarColor(ink, colors.surfaceContainerLow).luminance()
              for (surface in listOf(colors.surface, colors.surfaceContainerLow, colors.surfaceContainer,
                colors.surfaceContainerHigh, colors.surfaceContainerHighest)) {
                val bg = surface.luminance()
                val ratio = (maxOf(bg, mark) + .05f) / (minOf(bg, mark) + .05f)
                assertTrue("$seed dark=$dark bar contrast=$ratio", ratio >= 3f)
              }
            }
          }
        }
      }
    }
    compose.waitForIdle()
  }

  @Test fun wallpaperAndAdaptiveNavigationKeepTheReadingAcrossWidths() {
    val period = PeriodDto(totalTokens = 3_735_000, costUsd = 19.23)
    val exact = NumberFormat.getIntegerInstance().format(period.totalTokens)
    var width by mutableIntStateOf(320)
    var route by mutableStateOf("overview")
    compose.setContent {
      DeviceConfigurationOverride(DeviceConfigurationOverride.WindowSize(DpSize(width.dp, 800.dp))) {
        JiranTheme(ThemeSeedId.System, ThemeMode.Dark, ReduceMotionMode.Reduced) {
          val expected = if (Build.VERSION.SDK_INT >= 31) dynamicDarkColorScheme(LocalContext.current)
            else staticScheme(ThemeSeedId.Indigo, dark = true)
          check(MaterialTheme.colorScheme.primary == expected.primary)
          AdaptiveNavigation(route, { route = it.route }) {
            MetricHeroCard("今日用量", period)
          }
        }
      }
    }
    compose.onNodeWithText("3.7M").performClick()
    compose.onNodeWithText("设备").performClick()
    for (dp in listOf(600, 840, 1200, 1600, 320)) {
      compose.runOnIdle { width = dp }
      compose.onNodeWithText("设备").assertIsSelected()
      assertReadable(exact)
      assertReadable("估算费用  " + formatUsd(period.costUsd))
    }
  }

  @Test fun dockKeepsOneTargetPerDestinationAndMakesRoomForShortScreensAndLargeText() {
    var height by mutableIntStateOf(800)
    var scale by mutableFloatStateOf(1f)
    var route by mutableStateOf("analytics/trends")
    val changes = mutableListOf<String>()
    compose.setContent {
      DeviceConfigurationOverride(
        DeviceConfigurationOverride.WindowSize(DpSize(320.dp, height.dp)) then
          DeviceConfigurationOverride.FontScale(scale)
      ) {
        JiranTheme(ThemeSeedId.Indigo, ThemeMode.Dark, ReduceMotionMode.Reduced) {
          AdaptiveNavigation(route, { changes += it.route; route = it.route }) {
            Box(Modifier.fillMaxSize().testTag("reader"))
          }
        }
      }
    }
    compose.onNodeWithText("分析").assertIsSelected().assertHeightIsAtLeast(79.dp)
    for (item in Destinations.all) {
      assertNotEquals(item.icon, selectedNavigationIcon(item))
      val target = compose.onNodeWithText(item.label(compose.activity.resources)).assertWidthIsAtLeast(48.dp)
      val before = target.getUnclippedBoundsInRoot()
      target.performClick().assertIsSelected().performClick()
      assertEquals(before, target.getUnclippedBoundsInRoot())
    }
    compose.runOnIdle {
      assertEquals(Destinations.routes, changes)
      height = 400
    }
    val compact = compose.onNodeWithText("管理").assertIsSelected().getUnclippedBoundsInRoot()
    assertTrue(compact.bottom - compact.top in 63.dp..70.dp)
    compose.runOnIdle { scale = 2f }
    val body = compose.onNodeWithTag("reader").getUnclippedBoundsInRoot()
    for (item in Destinations.all) {
      val target = compose.onNodeWithText(item.label(compose.activity.resources)).assertIsDisplayed()
      assertTrue(body.bottom <= target.getUnclippedBoundsInRoot().top)
      assertReadable(item.label(compose.activity.resources))
    }
    compose.runOnIdle { route = "settings" }
    compose.onNodeWithText("管理").assertDoesNotExist()
    assertTrue(compose.onNodeWithTag("reader").getUnclippedBoundsInRoot().bottom > body.bottom)
  }

  @Test fun narrowDockRevealsTheActiveEndOfTheStripWithoutShrinkingTargets() {
    var route by mutableStateOf("more")
    compose.setContent {
      DeviceConfigurationOverride(
        DeviceConfigurationOverride.WindowSize(DpSize(224.dp, 600.dp)) then
          DeviceConfigurationOverride.FontScale(2f)
      ) {
        JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Reduced) {
          AdaptiveNavigation(route, { route = it.route }) { Box(Modifier.fillMaxSize()) }
        }
      }
    }
    fun checkTarget(label: String) {
      val target = compose.onNodeWithText(label).assertIsDisplayed().assertIsSelected()
      val bounds = target.getBoundsInRoot()
      assertTrue(bounds.right - bounds.left in 47.dp..72.dp)
      assertReadable(label)
    }
    checkTarget("管理")
    compose.runOnIdle { route = "overview" }
    checkTarget("总览")
  }

  @Test fun dockConsumesNavigationInsetOnceAndReleasesItToTheKeyboard() {
    org.junit.Assume.assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
    var keyboard by mutableStateOf(false)
    compose.setContent {
      val insets = WindowInsetsCompat.Builder()
        .setInsets(WindowInsetsCompat.Type.navigationBars(), Insets.of(0, 0, 0, 72))
        .setVisible(WindowInsetsCompat.Type.navigationBars(), true)
        .setInsets(WindowInsetsCompat.Type.ime(), if (keyboard) Insets.of(0, 0, 0, 224) else Insets.NONE)
        .setVisible(WindowInsetsCompat.Type.ime(), keyboard)
        .build()
      DeviceConfigurationOverride(DeviceConfigurationOverride.WindowInsets(insets)) {
        JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Reduced) {
          Box(Modifier.fillMaxSize().testTag("frame")) {
            ExpressiveNavigation("overview", true, {}) {
              Box(Modifier.fillMaxSize().testTag("reader"))
            }
          }
        }
      }
    }
    fun bottom(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInWindow.bottom
    val bar = compose.onNodeWithText("总览").fetchSemanticsNode().boundsInWindow
    assertEquals(72f, bottom("frame") - bar.bottom, 1f)
    assertEquals(bar.top, bottom("reader"), 1f)
    compose.runOnIdle { keyboard = true }
    compose.onNodeWithText("总览").assertDoesNotExist()
    assertEquals(224f, bottom("frame") - bottom("reader"), 1f)
  }

  @Test fun deviceUsageSurvivesNavigationPeriodChangesAndRefresh() {
    val host = "Studio-上海-移动开发工作站"
    val device = mutableStateOf(DeviceDto(
      deviceId = "lab/a", hostname = host, platform = "linux",
      periods = PeriodsDto(
        today = PeriodDto(totalTokens = 3_735_000, costUsd = 19.23),
        month = PeriodDto(totalTokens = 47_000_001, costUsd = 321.25)
      )
    ))
    largeDarkPage {
      val nav = rememberNavController()
      NavHost(nav, startDestination = "devices") {
        composable("devices") {
          DevicesScreen(listOf(device.value), nav, selectedDevice = "lab/a")
        }
        composable("device/{id}") { entry ->
          val current = device.value.takeIf { it.deviceId == entry.arguments?.getString("id") }
          DeviceDetailScreen(current, onBack = { nav.popBackStack() })
        }
      }
    }
    assertReadable(host)
    assertReadable("3.7M")
    assertReadable(formatUsd(19.23, compact = true))
    compose.onNodeWithText(host).assertIsSelected().performClick()
    compose.onNode(hasText("本月") and isSelectable()).performScrollTo().performClick()
    compose.onNodeWithText("本月用量 · Token").performScrollTo().performClick()
    compose.runOnIdle {
      val periods = device.value.periods
      device.value = device.value.copy(periods = periods.copy(month = periods.month.copy(totalTokens = 47_000_002)))
    }
    val precise = NumberFormat.getIntegerInstance().format(47_000_002)
    compose.onNodeWithText(precise).performScrollTo()
    assertReadable(precise)
    compose.onNodeWithContentDescription(compose.activity.getString(com.igng.tokenmonitor.android.R.string.back))
      .performClick()
    compose.onNodeWithText(host).assertIsSelected()
  }

  @Test fun fleetKeepsOfflineDevicesAndUsesOnlyAvailableExchangeRates() {
    fun device(id: String?, name: String, factor: Int) = DeviceDto(
      deviceId = id, hostname = name, platform = "linux",
      periods = PeriodsDto(today = PeriodDto(totalTokens = 1_245_000L * factor, costUsd = 6.41 * factor))
    )
    val devices = listOf(
      device("s", "Studio", 1), device("n", "Notebook", 2),
      device(null, "Archive", 3).copy(stale = true)
    )
    var fx by mutableStateOf(DisplayFx("CNY"))
    largeDarkPage {
      CompositionLocalProvider(LocalDisplayFx provides fx) {
        DevicesScreen(devices, rememberNavController(), selectedDevice = "n")
      }
    }
    compose.onNodeWithText("2 在线", substring = true).assertIsDisplayed()
    val active = compose.onNodeWithText("Notebook")
    active.assertIsSelected().assert(hasText("2.5M")).assert(hasText(formatUsd(12.82)))
    compose.runOnIdle { fx = DisplayFx("CNY", mapOf("CNY" to 7.1)) }
    active.assertIsSelected().assert(hasText(formatMoney(12.82, "CNY", 7.1)))
    val list = compose.onNode(hasScrollToIndexAction())
    list.performScrollToNode(hasText("Studio"))
    compose.onNodeWithText("Studio").assert(hasText("1.2M"))
    list.performScrollToNode(hasText("Archive"))
    compose.onNodeWithText("Archive").assertHasNoClickAction()
    compose.onNodeWithText("离线", substring = true).performScrollTo().assertIsDisplayed()
    compose.onNodeWithText("3.7M").performScrollTo()
    assertReadable("3.7M")
  }

  @Test fun quotasKeepAccountIdentityStatusAndUnknownWindowsAtDoubleType() {
    val email = "long.account.name@example.test"
    val account = LimitProviderDto(
      provider = "codex", accountKey = "first", accountEmail = email, status = "ok",
      windows = listOf(LimitWindowDto(kind = "weekly", usedPercent = 93.0),
        LimitWindowDto(kind = "other", label = "备用窗口"))
    )
    val other = LimitProviderDto(provider = "claude", accountKey = "second", accountName = "Studio")
    val stats = mutableStateOf(StatsDto(limits = LimitsDto(providers = listOf(account, other))))
    largeDarkPage { StatusScreen(stats.value, onManage = {}) }
    compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(email))
    compose.onNodeWithText(email).performScrollTo()
    assertReadable(email)
    assertReadable("7%")
    compose.onNodeWithText(email).performClick()
    compose.onNodeWithText("备用窗口 · 未知").performScrollTo().assertIsDisplayed()
    compose.runOnIdle {
      val refreshed = account.copy(windows = listOf(account.windows[0].copy(usedPercent = 100.0), account.windows[1]))
      stats.value = StatsDto(limits = LimitsDto(providers = listOf(refreshed, other)))
    }
    compose.onNodeWithText("备用窗口 · 未知").assertExists()
    compose.onNodeWithText("0%").performScrollTo().assertIsDisplayed()
  }

  @Test fun quotaFilterKeepsTheSourceAcrossAnUpdateAndResetsWhenRemoved() {
    val managed = LimitProviderDto(provider = "codex", accountKey = "managed", accountName = "Managed")
    val report = LimitProviderDto(
      provider = "codex", accountKey = "reported:one", accountName = "Slot",
      reporting = QuotaReportingDto("a", "Pool A"), status = "ok"
    )
    fun stats(vararg accounts: LimitProviderDto) = StatsDto(limits = LimitsDto(providers = accounts.toList()))
    val data = mutableStateOf(stats(managed, report))
    largeDarkPage { StatusScreen(data.value, onManage = {}) }
    compose.onNodeWithText("全部来源").performClick()
    compose.runOnIdle { data.value = stats(managed, report.copy(stale = true)) }
    compose.onNodeWithText("Pool A").performClick()
    compose.onNodeWithText("管理账号").assertDoesNotExist()
    compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Slot"))
    compose.onNodeWithText("待更新").assertExists()
    compose.runOnIdle { data.value = stats(managed) }
    compose.onNodeWithText("全部来源").assertDoesNotExist()
    compose.onNodeWithText("管理账号").assertExists()
    compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Managed"))
  }

  @Test fun customPeriodHasNoQuickSelectionAndChangingPeriodKeepsTargetsStable() {
    var period by mutableStateOf(AnalyticsPeriodKind.Custom)
    largeDarkPage {
      Box(Modifier.width(224.dp)) { PeriodSelector(period, ranges = true, onSelect = { period = it }) }
    }
    val today = compose.onNodeWithText("今日")
    today.assertIsNotSelected().assertHeightIsAtLeast(48.dp).assertWidthIsAtLeast(48.dp)
    val width = today.fetchSemanticsNode().size.width
    val month = compose.onNodeWithText("本月")
    month.performScrollTo().performClick().assertIsSelected()
    assertEquals(AnalyticsPeriodKind.Month, period)
    assertEquals(width, today.fetchSemanticsNode().size.width)
    assertReadable("本月")
  }

  @Test fun modelRowsKeepUnknownCostsSeparateFromZeroAndLongPressStillCompares() {
    val name = "claude-sonnet-4-6"
    val rows = buildModelRows(PeriodDto(
      models = mapOf(name to 963_000L, "gpt-5.4" to 924_000L),
      modelCosts = mapOf("gpt-5.4" to 0.0)
    ))
    var comparing by mutableStateOf(false)
    var selection by mutableStateOf(emptySet<String>())
    largeDarkPage {
      LazyColumn {
        modelWorkspaceItems(
          rows, query = "", onQueryChange = {}, sort = ModelSort.Tokens, onSortChange = {},
          compareMode = comparing, onToggleCompareMode = { comparing = !comparing },
          selectedModels = selection, onToggleComparison = { selection += it },
          onOpenDetail = { fail("Unexpected detail navigation") }
        )
      }
    }
    val list = compose.onNode(hasScrollToIndexAction())
    list.performScrollToNode(hasText(name))
    val first = compose.onNodeWithText(name).performScrollTo()
    first.assert(hasText("—"))
    assertReadable(name)
    first.performTouchInput { longClick() }
    compose.runOnIdle { assertEquals(setOf(name), selection) }
    list.performScrollToNode(hasText("gpt-5.4"))
    compose.onNodeWithText("gpt-5.4").performScrollTo().assert(hasText(formatUsd(0.0))).performClick()
    compose.runOnIdle { assertEquals(setOf(name, "gpt-5.4"), selection) }
  }

  @Test fun largeReadingsDoNotMoveThePlotWhileChangingTheSelectedDay() {
    val dates = listOf(
      HistoryDayDto(date = "2026-01-01", tokens = 1.0, activeTimeMs = 2_400_000.0),
      HistoryDayDto(date = "2026-01-02", tokens = 3_892_210.0, activeTimeMs = 24_000_000.0)
    )
    var metric by mutableStateOf(TrendMetric.Tokens)
    largeDarkPage {
      Box(Modifier.width(256.dp)) { DailyTrendChart(dates, metric) }
    }
    val chart = compose.onNodeWithContentDescription("Token 趋势", substring = true)
    val top = chart.getUnclippedBoundsInRoot().top
    chart.performSemanticsAction(SemanticsActions.SetProgress) { assertTrue(it(.95f)) }
    assertEquals(top, chart.getUnclippedBoundsInRoot().top)
    chart.assert(hasStateDescription("2026-01-01  " + formatTokens(1)))
    chart.performSemanticsAction(SemanticsActions.SetProgress) { assertTrue(it(.05f)) }
    chart.assert(hasStateDescription("2026-01-02  " + formatTokens(3_892_210)))
    chart.performSemanticsAction(SemanticsActions.SetProgress) { assertTrue(it(0f)) }
    compose.runOnIdle { metric = TrendMetric.ActiveTime }
    compose.onNodeWithContentDescription("活跃时长 趋势", substring = true)
      .assert(hasStateDescription("2026-01-01  " + formatActiveTimeMs(dates.first().activeTimeMs)))
  }

  @Test fun dualTrendSharesThePinnedDayAcrossInputMethodsAndRollingData() {
    fun days(first: Int) = (first..first + 2).map {
      HistoryDayDto(date = "2026-01-0$it", tokens = it.toDouble(), cost = it * .25)
    }
    val history = mutableStateOf(days(1))
    compose.setContent {
      JiranTheme(ThemeSeedId.System, ThemeMode.Light, ReduceMotionMode.Reduced) {
        DailyTrendChart(history.value, TrendMetric.Dual)
      }
    }
    val tokens = compose.onNodeWithContentDescription("Token 趋势", substring = true)
    val cost = compose.onNodeWithContentDescription("费用 趋势", substring = true)
    tokens.performTouchInput { swipeLeft() }
    cost.assert(hasStateDescription("2026-01-01  " + formatUsd(.25)))
    tokens.performTouchInput { click(center) }
    cost.assert(hasStateDescription("2026-01-02  " + formatUsd(.5)))
    cost.performSemanticsAction(SemanticsActions.RequestFocus)
    cost.performKeyInput { pressKey(Key.DirectionRight) }
    tokens.assert(hasStateDescription("2026-01-03  3 token"))
    compose.runOnIdle { history.value = days(2) }
    cost.assert(hasStateDescription("2026-01-03  " + formatUsd(.75)))
    tokens.performSemanticsAction(SemanticsActions.SetProgress) { it(0f) }
    cost.assert(hasStateDescription("2026-01-02  " + formatUsd(.5)))
    cost.performKeyInput { pressKey(Key.Escape) }
    tokens.assert(hasStateDescription("2026-01-04  4 token"))
    tokens.performTouchInput { click(center) }
    compose.onNodeWithContentDescription("跟随最新日期").assertHeightIsAtLeast(48.dp).performClick()
    compose.runOnIdle { history.value = days(3) }
    tokens.assert(hasStateDescription("2026-01-05  5 token"))
    compose.onNodeWithContentDescription("跟随最新日期").assertDoesNotExist()
  }
}
