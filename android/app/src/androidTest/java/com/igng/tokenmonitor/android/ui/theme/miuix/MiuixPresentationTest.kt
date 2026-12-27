package com.igng.tokenmonitor.android.ui.theme.miuix

import android.content.Context
import android.content.ContextWrapper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.window.layout.FoldingFeature.Orientation
import androidx.window.testing.layout.FoldingFeature
import androidx.window.testing.layout.TestWindowLayoutInfo
import androidx.window.testing.layout.WindowLayoutInfoPublisherRule
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.AdaptiveNavigation
import com.igng.tokenmonitor.android.ui.AdaptivePanes
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.haptics.LocalHapticsMode
import com.igng.tokenmonitor.android.ui.more.ComponentStylePicker
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.widget.WidgetPalettes
import java.time.LocalDate
import org.junit.Assert.*
import org.junit.Assume.assumeNotNull
import org.junit.Rule
import org.junit.Test

class MiuixPresentationTest {
  @get:Rule(order = 0) val posture = WindowLayoutInfoPublisherRule()
  @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

  @Test fun packagedKitOwnsEveryControlAndBothNavigationSurfaces() {
    assumeNotNull(miuixStyle)
    val presentation = requireNotNull(miuixStyle).presentation
    assertNotNull(presentation.pages)
    assertNotNull(presentation.compactNavigation)
    assertNotNull(presentation.wideNavigation)
    val inherited = presentation.components.javaClass.methods.filter {
      it.declaringClass == MaterialComponents::class.java &&
        !java.lang.reflect.Modifier.isStatic(it.modifiers) && !it.isSynthetic
    }
    assertTrue("Unexpected default controls: ${inherited.map { it.name }}", inherited.isEmpty())
  }

  @Test fun onlyAPackagedProviderCanRestoreTheRequestedStyle() {
    val file = compose.activity.getSharedPreferences("miuix_test", Context.MODE_PRIVATE)
    val context = object : ContextWrapper(compose.activity) {
      override fun getSharedPreferences(name: String?, mode: Int) = file
    }
    file.edit().clear().putString("component_style", "miuix")
      .putString("theme_seed", "teal").putString("theme_mode", "dark")
      .putString("analytics_device_filter", "studio").commit()
    val store = UserPreferencesStore(context)
    val requested = store.read()
    val packaged = try {
      Class.forName("com.igng.tokenmonitor.android.ui.theme.miuix.CommunityMiuix", false, context.classLoader)
      true
    } catch (_: ClassNotFoundException) {
      false
    }
    assertEquals(packaged, miuixStyle != null)
    assertEquals("miuix", requested.componentStyleId)
    assertEquals("studio", requested.deviceFilter)
    assertEquals(if (packaged) 1 else 0, componentStyles.available.count { it.id == "miuix" })
    compose.setContent {
      val prefs by store.preferences.collectAsState()
      JiranTheme(prefs.themeSeed, prefs.themeMode, ReduceMotionMode.Reduced, prefs.componentStyleId) {
        var draft by remember { mutableIntStateOf(0) }
        Column(Modifier.verticalScroll(rememberScrollState())) {
          ComponentStylePicker(store::setComponentStyle)
          OptionGroup(listOf("甲", "乙"), draft, { draft = it })
          Text("draft=$draft dark=${LocalDarkTheme.current} motion=${motionEnabled()}")
          Text("brand=${themeSeedSwatch(prefs.themeSeed).toArgb()}")
        }
      }
    }
    val widget = WidgetPalettes.resolve(context, requested)
    compose.onNodeWithText("brand=${widget.brand}").performScrollTo().assertIsDisplayed()
    assertEquals(requested, UserPreferencesStore(context).read())
    if (packaged) {
      compose.onNodeWithText("MIUIX").assertIsSelected()
      compose.onNodeWithText("乙").performScrollTo().performClick()
      for (other in componentStyles.available.filter { it.id == MATERIAL_STYLE_ID || it.id == COUI_STYLE_ID }) {
        compose.onNodeWithText(other.label).performScrollTo().performClick()
        compose.onNodeWithText(other.label).assertIsSelected()
        assertEquals(requested.copy(componentStyleId = other.id), store.read())
        compose.onNodeWithText("MIUIX").performScrollTo().performClick()
        compose.onNodeWithText("MIUIX").assertIsSelected()
        compose.onNodeWithText("draft=1 dark=true motion=false").assertExists()
        assertEquals(requested, UserPreferencesStore(context).read())
        assertEquals(widget, WidgetPalettes.resolve(context, store.read()))
      }
    } else {
      compose.onNodeWithText("MIUIX").assertDoesNotExist()
      compose.onNodeWithText(componentStyles.default.label).assertIsSelected()
      assertEquals(WidgetPalettes.resolve(context, requested.copy(componentStyleId = MATERIAL_STYLE_ID)), widget)
    }
    file.edit().clear().apply()
  }

  @Test fun widgetAndPreviewUseTheInstalledPaletteAcrossModesAndSeeds() {
    val context = compose.activity
    val effective = miuixStyle ?: componentStyles.default
    for (mode in ThemeMode.entries) for (seed in ThemeSeedId.entries) {
      val prefs = UserPreferences(themeSeed = seed, themeMode = mode, componentStyleId = "miuix")
      val widget = WidgetPalettes.resolve(context, prefs)
      if (mode != ThemeMode.System) assertEquals(mode == ThemeMode.Dark, widget.isDark)
      val sheet = effective.presentation.environment(context, seed, widget.isDark).scheme
      assertEquals(appScheme(context, seed, widget.isDark).primary, sheet.primary)
      assertEquals(sheet.primary.toArgb(), widget.brand)
      assertEquals(sheet.surfaceContainerLow.toArgb(), widget.surfaceTop)
      assertEquals(sheet.onSurfaceVariant.toArgb(), widget.fg2)
      assertEquals(sheet.surfaceContainerHighest.toArgb(), widget.track)
    }
  }

  @Test fun foldingMovesTheCompanionAndKeepsTheInspectedDeviceDate() {
    val days = listOf(HistoryDayDto("2026-12-01", 10.0), HistoryDayDto("2026-12-02", 20.0))
    compose.setContent {
      TestSurface {
        AdaptiveNavigation("device/test", {}) {
          AdaptivePanes("device", companion = { Text("设备列表") }, extra = {}) {
            Column(Modifier.verticalScroll(rememberScrollState())) {
              DailyTrendChart(days, TrendMetric.Tokens)
            }
          }
        }
      }
    }
    val chart = compose.onNodeWithContentDescription("趋势，左右滑动查看各期数据")
    chart.performSemanticsAction(SemanticsActions.SetProgress) { it(0f) }
    for (orientation in listOf(Orientation.VERTICAL, Orientation.HORIZONTAL)) {
      val fold = compose.runOnIdle { FoldingFeature(compose.activity, size = 20, orientation = orientation) }
      posture.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(fold)))
      compose.waitUntil(8000) {
        val pane = compose.onAllNodesWithText("设备列表").fetchSemanticsNodes().singleOrNull()
        val bounds = pane?.boundsInWindow ?: return@waitUntil false
        if (orientation == Orientation.VERTICAL) bounds.right <= fold.bounds.left
        else bounds.top >= fold.bounds.bottom
      }
      chart.performScrollTo().assertIsDisplayed().assert(SemanticsMatcher.expectValue(
        SemanticsProperties.StateDescription, "2026-12-01，用量 10 token，已固定"
      ))
    }
    posture.overrideWindowLayoutInfo(TestWindowLayoutInfo(emptyList()))
    chart.assert(SemanticsMatcher.expectValue(
      SemanticsProperties.StateDescription, "2026-12-01，用量 10 token，已固定"
    ))
  }

  @Test fun oneCursorInspectsBothUnitsAndSurvivesRollingHistory() {
    val days = mutableStateOf((1..3).map { HistoryDayDto("2026-12-0$it", it.toDouble(), it * .5) })
    val metric = mutableStateOf(TrendMetric.Dual)
    compose.setContent {
      TestSurface {
        CompositionLocalProvider(LocalDisplayFx provides DisplayFx("CNY", mapOf("CNY" to 7.0))) {
          DailyTrendChart(days.value, metric.value)
        }
      }
    }
    val chart = compose.onNodeWithContentDescription("趋势，左右滑动查看各期数据")
    fun contains(value: String) = chart.assert(SemanticsMatcher("Reading $value") {
      it.config[SemanticsProperties.StateDescription].contains(value)
    })
    chart.performSemanticsAction(SemanticsActions.SetProgress) { it(1f) }
    contains("2026-12-02")
    contains("¥7.00")
    compose.runOnIdle {
      days.value = (2..4).map { HistoryDayDto("2026-12-0$it", it * 5.0, it.toDouble(), 3_600_000.0) }
    }
    contains("2026-12-02")
    contains("10 token")
    contains("¥14.00")
    chart.performSemanticsAction(SemanticsActions.RequestFocus)
    chart.performKeyInput { pressKey(Key.DirectionRight) }
    contains("2026-12-03")
    chart.performTouchInput { click(center) }
    contains("跟随最新")
    contains("2026-12-04")
    chart.performTouchInput { swipeLeft() }
    contains("2026-12-02")
    compose.runOnIdle { metric.value = TrendMetric.ActiveTime }
    contains("1.0h")
    compose.runOnIdle { days.value = listOf(HistoryDayDto("2026-12-06", activeTimeMs = Double.NaN)) }
    chart.assertDoesNotExist()
    val single = compose.onNodeWithContentDescription("单日趋势")
    single.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "2026-12-06，活跃时长 —"))
      .assert(SemanticsMatcher.keyNotDefined(SemanticsActions.SetProgress))
      .assertHasNoClickAction()
  }

  @Test fun chartShowsAndAnnouncesAReportedZeroSeparatelyFromAMissingReading() {
    val days = listOf(
      HistoryDayDto("2026-12-01", 0.0),
      HistoryDayDto("2026-12-02", Double.NaN),
      HistoryDayDto("2026-12-03", 12.0)
    )
    compose.setContent {
      TestSurface {
        DailyTrendChart(days, TrendMetric.Tokens,
          Modifier.width(320.dp).background(MaterialTheme.colorScheme.surfaceContainerLow))
      }
    }
    val chart = compose.onNodeWithContentDescription("趋势，左右滑动查看各期数据")
    val pixels = chart.captureToImage().toPixelMap()
    // The first and second slots have the same guides and background. Only the
    // first has a zero mark. Compare relative brightness to tolerate antialiasing.
    fun brightest(x: Int) = (0 until pixels.height).maxOf { y -> pixels[x, y].luminance() }
    assertTrue(brightest(pixels.width / 6) > brightest(pixels.width / 2) + .1f)
    chart.performTouchInput { click(center.copy(x = width / 6f)) }
    chart.assert(SemanticsMatcher.expectValue(
      SemanticsProperties.StateDescription, "2026-12-01，用量 0 token，已固定"
    ))
    chart.performTouchInput { click(center) }
    chart.assert(SemanticsMatcher.expectValue(
      SemanticsProperties.StateDescription, "2026-12-02，用量 —，已固定"
    ))
  }

  @Test fun narrowDeviceListShowsLiveFactsAndOnlyOpensAnIdentifiedDevice() {
    val devices = mutableStateOf(listOf(
      DeviceDto(deviceId = " a/b ", hostname = "Studio",
        periods = PeriodsDto(today = PeriodDto(totalTokens = 1800, costUsd = 2.5))),
      DeviceDto(deviceId = " ", hostname = "No ID"),
      DeviceDto(deviceId = "stale", hostname = "Offline", stale = true)
    ))
    var opened: String? = null
    compose.setContent {
      TestSurface(fontScale = 2f) {
        Box(Modifier.width(320.dp)) {
          val sorted = fleetSorted(devices.value)
          val online = sorted.filter { deviceCountsAsOnline(it.stale, it.clientStatus) }
          MiuixDevices(DevicesPage(sorted, online, isLoading = true, selectedDevice = "a/b") { opened = it })
        }
      }
    }
    val list = compose.onNode(hasScrollToIndexAction())
    compose.onNodeWithText("2 在线 · 3 台合计").assertIsDisplayed()
    list.performScrollToNode(hasText("今日对比"))
    val identified = hasText("Studio") and hasClickAction()
    list.performScrollToNode(identified)
    compose.onNode(identified).assertIsSelected().performClick()
    compose.runOnIdle { assertEquals("a/b", opened) }
    list.performScrollToNode(hasText("No ID") and hasText("在线", substring = true))
    compose.onNode(hasText("No ID") and hasClickAction()).assertDoesNotExist()
    list.performScrollToNode(hasText("Offline"))
    compose.onNode(hasText("Offline") and hasText("离线", substring = true)).assertExists()
    compose.runOnIdle { devices.value = emptyList() }
    compose.onNodeWithText("正在加载设备…").assertExists()
  }

  @Test fun largeTypePreservesSelectionAndLongPressActions() {
    var compared = false
    compose.setContent {
      TestSurface(fontScale = 2f) {
        var index by remember { mutableIntStateOf(2) }
        Column(Modifier.width(320.dp).verticalScroll(rememberScrollState())) {
          OptionGroup(listOf("按日统计", "按月统计", "全部时间"), index, { index = it })
          DataRow(primary = "工作站", trailingPrimary = "123,456 token", trailingSecondary = "¥7.00",
            onClick = {}, onLongClick = { compared = true })
          SwitchRow(false, {}, enabled = false, label = "测试开关")
        }
      }
    }
    compose.onNodeWithText("全部时间").assertIsSelected().assertIsDisplayed()
    compose.onNodeWithText("按日统计").performScrollTo().performClick().assertIsSelected()
    compose.onNodeWithText("工作站").performScrollTo()
      .performSemanticsAction(SemanticsActions.OnLongClick)
    compose.runOnIdle { assertTrue(compared) }
    compose.onNodeWithContentDescription("测试开关").assertIsNotEnabled()
  }

  @Test fun narrowDetailBarPreservesAllTargetsAtDoubleTextSize() {
    val actions = mutableListOf<String>()
    compose.setContent {
      TestSurface(fontScale = 2f) {
        Box(Modifier.width(220.dp)) {
          DetailBar("设备详情", onBack = { actions += "back" }, onHome = { actions += "home" }) {
            IconAction(Symbols.Settings, "管理设备", { actions += "manage" })
          }
        }
      }
    }
    compose.onNodeWithText("设备详情").assertIsDisplayed()
    for (label in listOf(compose.activity.getString(R.string.back), "管理设备",
      compose.activity.getString(R.string.back_overview))) {
      compose.onNodeWithContentDescription(label).assertIsDisplayed()
        .assertWidthIsAtLeast(TouchMin).assertHeightIsAtLeast(TouchMin).performClick()
    }
    compose.runOnIdle { assertEquals(listOf("back", "manage", "home"), actions) }
  }

  @Test fun switchingToMiuixAndBackKeepsTheLiveNavigationDraft() {
    assumeNotNull(miuixStyle)
    var style by mutableStateOf(MATERIAL_STYLE_ID)
    var motion by mutableStateOf(ReduceMotionMode.Full)
    var route by mutableStateOf("settings")
    compose.setContent {
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, motion, style) {
        AdaptiveNavigation(route, {}) {
          var draft by remember { mutableIntStateOf(0) }
          ActionButton("编辑 $draft", { draft++ })
        }
      }
    }
    compose.onNodeWithText("编辑 0").performClick()
    for (id in listOf("miuix", MATERIAL_STYLE_ID, "miuix")) {
      compose.runOnIdle { style = id }
      compose.onNodeWithText("编辑 1").assertIsDisplayed()
      compose.runOnIdle { route = "overview" }
      compose.onNodeWithText("编辑 1").assertIsDisplayed()
      compose.runOnIdle { motion = ReduceMotionMode.Reduced }
      compose.onNodeWithText("编辑 1").assertIsDisplayed()
      compose.runOnIdle { motion = ReduceMotionMode.Full }
      compose.onNodeWithText("编辑 1").assertIsDisplayed()
    }
  }

  @Test fun kitNavigationCommitsOnceAndKeepsTheLiveDestinationWhenTheBarDisappears() {
    assumeNotNull(miuixStyle)
    val route = mutableStateOf("analytics/trends")
    val calls = mutableListOf<String>()
    val show = mutableStateOf(true)
    compose.setContent {
      TestSurface(motion = true) {
        val navigate = requireNotNull(LocalComponentStyle.current.presentation.compactNavigation)
        Box(Modifier.width(320.dp)) {
          navigate(route.value, show.value, { calls += it.route; route.value = it.route }) {
            var draft by remember { mutableIntStateOf(0) }
            val clearance = LocalFloatingNavigationInset.current
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = clearance)) {
              ActionButton("编辑 $draft", { draft++ })
              Spacer(Modifier.height(1200.dp))
              ActionButton("最后一项", {})
            }
          }
        }
      }
    }
    compose.onNodeWithContentDescription("分析").assertIsSelected()
    compose.onNodeWithText("编辑 0").performClick()
    val devices = compose.onNodeWithContentDescription("设备")
    devices.performTouchInput { click(center) }
    devices.assertIsSelected().performClick()
    val last = compose.onNodeWithText("最后一项")
    compose.onNode(hasScrollAction()).performTouchInput { swipeUp() }
    last.assertIsDisplayed()
    assertTrue(last.fetchSemanticsNode().boundsInRoot.bottom <= devices.fetchSemanticsNode().boundsInRoot.top)
    compose.runOnIdle {
      assertEquals(listOf("devices"), calls)
      show.value = false
    }
    devices.assertDoesNotExist()
    compose.onNodeWithText("编辑 1").performScrollTo().assertIsDisplayed()
  }

  @Test fun kitChoicesRespectAnUnlistedPeriodAndOneActionPerSelection() {
    assumeNotNull(miuixStyle)
    val changes = mutableListOf<Int>()
    compose.setContent {
      TestSurface(motion = true) {
        var index by remember { mutableIntStateOf(-1) }
        Column(Modifier.width(320.dp)) {
          OptionGroup(listOf("今日", "本周", "本月"), index, { index = it; changes += it })
          SectionTabs(listOf("工具", "模型", "趋势"), index.coerceAtLeast(0),
            { index = it; changes += it }, showTrack = true)
          RadioRow(index == 0, { index = 0; changes += 0 }, "默认范围", description = "按报告时区")
        }
      }
    }
    compose.onNodeWithText("今日").assertIsNotSelected()
    compose.onNodeWithText("本周").performClick().assertIsSelected()
    compose.onNodeWithText("本月").performClick().assertIsSelected().performClick()
    compose.onNodeWithText("模型").assertHeightIsAtLeast(TouchMin).performClick().assertIsSelected()
    compose.onNodeWithText("默认范围").performClick().assertIsSelected()
    compose.runOnIdle { assertEquals(listOf(1, 2, 1, 0), changes) }
  }

  @Test fun compactNavigationAndSwitchKeepOneLiveBodyAndOneActionPerTap() {
    var toggles = 0
    val visible = mutableStateOf(true)
    val route = mutableStateOf("overview")
    compose.setContent {
      TestSurface(fontScale = 2f) {
        val navigate = requireNotNull(LocalComponentStyle.current.presentation.compactNavigation)
        Box(Modifier.width(320.dp)) {
          navigate(route.value, visible.value, { route.value = it.route }) {
            var checked by remember { mutableStateOf(false) }
            Column(Modifier.verticalScroll(rememberScrollState())) {
              SwitchRow(checked, { toggles++; checked = it }, label = "同步选项", showLabel = true)
              Text("current=${route.value}")
            }
          }
        }
      }
    }
    compose.onNodeWithText("同步选项").assertIsOff().performClick().assertIsOn()
    compose.onNodeWithText("设备").performClick().assertIsSelected()
    compose.onNodeWithText("current=devices").assertExists()
    compose.runOnIdle {
      assertEquals(1, toggles)
      visible.value = false
    }
    compose.onNodeWithText("设备").assertDoesNotExist()
    compose.onNodeWithText("同步选项").assertIsOn()
    compose.runOnIdle {
      visible.value = true
      route.value = "analytics/trends"
    }
    compose.onNodeWithText("分析").assertIsSelected()
    compose.onNodeWithText("同步选项").assertIsOn()
  }

  @Test fun expandedKitRailKeepsNestedSelectionAndDispatchesOneKeyboardAction() {
    assumeNotNull(miuixStyle)
    val calls = mutableListOf<String>()
    compose.setContent {
      TestSurface(motion = true) {
        val rail = requireNotNull(LocalComponentStyle.current.presentation.wideNavigation)
        var route by remember { mutableStateOf("device/studio") }
        rail(route, true, { calls += it.route; route = it.route }) { Text("当前 $route") }
      }
    }
    compose.onNodeWithContentDescription("设备").assertIsSelected()
    val overview = compose.onNodeWithContentDescription("总览")
    overview.performSemanticsAction(SemanticsActions.RequestFocus)
    overview.performKeyInput { pressKey(Key.Enter) }
    overview.assertIsSelected()
    compose.onNodeWithText("当前 overview").assertIsDisplayed()
    compose.runOnIdle { assertEquals(listOf("overview"), calls) }
  }

  @Test fun bothRailWidthsKeepTheLiveBodyAndDoNotReselectTheCurrentRoute() {
    val expanded = mutableStateOf(false)
    val calls = mutableListOf<String>()
    compose.setContent {
      TestSurface {
        val rail = requireNotNull(LocalComponentStyle.current.presentation.wideNavigation)
        var route by remember { mutableStateOf("overview") }
        rail(route, expanded.value, { calls += it.route; route = it.route }) {
          var draft by remember { mutableIntStateOf(0) }
          ActionButton("编辑 $draft", { draft++ })
        }
      }
    }
    compose.onNodeWithText("总览").assertIsSelected().performClick()
    compose.onNodeWithText("编辑 0").performClick()
    compose.runOnIdle { expanded.value = true }
    compose.onNodeWithText("编辑 1").assertExists()
    compose.onNodeWithText("管理").performScrollTo().performClick().assertIsSelected()
    compose.runOnIdle { assertEquals(listOf("more"), calls) }
  }

  @Test fun installedKitPreservesTheHeroAndGroupedRowActions() {
    assumeNotNull(miuixStyle)
    var clicked = 0
    compose.setContent {
      TestSurface(fontScale = 1.4f) {
        Column(Modifier.width(320.dp).verticalScroll(rememberScrollState())) {
          PageHeading("管理")
          MetricHeroCard("本周", PeriodDto(totalTokens = 2300))
          SettingsGroup(title = "系统与配置") {
            RowGroup {
              DataRow("小组件", disclosure = true, onClick = { clicked++ })
              DataRow("设置", secondary = "外观与交互", disclosure = true, dividerAbove = true, onClick = { clicked++ })
            }
          }
        }
      }
    }
    compose.onNodeWithText("2.3K").performScrollTo().performClick()
    compose.onNodeWithText("2.3K").assertDoesNotExist()
    compose.onNodeWithText("设置").performScrollTo().assertHeightIsAtLeast(TouchMin).performClick()
    compose.runOnIdle { assertEquals(1, clicked) }
  }

  @Test fun credentialEditorUsesPasswordSemanticsAndDisablesSubmissionWhileBusy() {
    assumeNotNull(miuixStyle)
    val busy = mutableStateOf(true)
    var submitted = 0
    compose.setContent {
      TestSurface(motion = true) {
        var value by remember { mutableStateOf("") }
        FormDialog({}, title = "编辑", dismissText = "取消", confirmText = "保存",
          onConfirm = if (busy.value) null else ({ submitted++ })) {
          FormField(value, { value = it }, "输入", isPassword = true, clearable = true)
        }
      }
    }
    compose.onNode(hasSetTextAction()).assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Password))
      .performTextInput("abc")
    compose.onNodeWithContentDescription("清空").performClick()
    compose.onNodeWithContentDescription("清空").assertDoesNotExist()
    compose.onNodeWithText("保存").assertIsNotEnabled()
    compose.runOnIdle { busy.value = false }
    compose.onNodeWithText("保存").performSemanticsAction(SemanticsActions.OnClick)
    compose.runOnIdle { assertEquals(1, submitted) }
  }

  @Test fun dateWheelsExposeAdjustableHourAndCommitTheInclusiveFleetRange() {
    assumeNotNull(miuixStyle)
    val date = LocalDate.of(2028, 2, 29)
    var result: List<Any>? = null
    compose.setContent {
      TestSurface(motion = true) {
        requireNotNull(LocalComponentStyle.current.presentation.pages).DateRange(
          date, "UTC", date, date, 9, 10, {}
        ) { start, end, first, last -> result = listOf(start, end, first, last) }
      }
    }
    val hours = compose.onNodeWithContentDescription("时")
    hours.performSemanticsAction(SemanticsActions.SetProgress) { assertTrue(it(11f)) }
    compose.onNodeWithText("应用").assertIsNotEnabled()
    compose.onNodeWithText("结束").performScrollTo().performClick()
    hours.performSemanticsAction(SemanticsActions.SetProgress) { assertTrue(it(11f)) }
    compose.onNodeWithText("应用").assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)
    compose.runOnIdle { assertEquals(listOf(date, date, 11, 11), result) }
  }

  @Test fun reducedMotionRangePresetReplacesBothDatesAndHoursWithoutAWheel() {
    assumeNotNull(miuixStyle)
    val date = LocalDate.of(2026, 3, 1)
    var result: List<Any>? = null
    compose.setContent {
      TestSurface {
        requireNotNull(LocalComponentStyle.current.presentation.pages).DateRange(
          date, "UTC", date, date, 9, 10, {}
        ) { start, end, first, last -> result = listOf(start, end, first, last) }
      }
    }
    compose.onNodeWithContentDescription("增加时").assertExists()
    compose.onNodeWithText("近 7 日").performScrollTo().performClick()
    compose.onNodeWithText("应用").performSemanticsAction(SemanticsActions.OnClick)
    compose.runOnIdle { assertEquals(listOf(date.minusDays(6), date, 0, 23), result) }
  }

  /** Exercise the presentation slots even in a build without the kit. Never add a test style to the picker. */
  @Composable
  private fun TestSurface(fontScale: Float = 1f, motion: Boolean = false, content: @Composable () -> Unit) {
    val style = remember { miuixStyle ?: miuixPresentation(object : MiuixComponents() {
      override val pages = null

      @Composable
      override fun Provide(scheme: ColorScheme, dark: Boolean, motion: Boolean, content: @Composable () -> Unit) {
        content()
      }

      @Composable
      override fun NavigationSurface(content: @Composable RowScope.() -> Unit) { Row(content = content) }

      @Composable
      override fun RailSurface(
        route: String?, select: (Destination) -> Unit, expanded: Boolean, content: @Composable ColumnScope.() -> Unit
      ) {
        Column(Modifier.width(if (expanded) 240.dp else 88.dp).verticalScroll(rememberScrollState()), content = content)
      }

      @Composable
      override fun Messages(host: SnackbarHostState) = Unit

      @Composable
      override fun RadioMark(selected: Boolean) = Unit

      @Composable
      override fun SettingRow(
        primary: String, secondary: String?, leading: @Composable (() -> Unit)?, disclosure: Boolean, padding: Dp
      ) {
        Row {
          leading?.invoke()
          Text(primary)
          if (secondary != null) Text(secondary)
        }
      }
    }) }
    val context = LocalContext.current
    val environment = remember(style, context) { style.presentation.environment(context, ThemeSeedId.Teal, true) }
    CompositionLocalProvider(
      LocalComponentStyle provides style, LocalDarkTheme provides true, LocalMotionEnabled provides motion,
      LocalHapticsMode provides HapticsMode.Off,
      LocalDensity provides Density(LocalDensity.current.density, fontScale)
    ) {
      environment.provide(motion, content)
    }
  }
}
