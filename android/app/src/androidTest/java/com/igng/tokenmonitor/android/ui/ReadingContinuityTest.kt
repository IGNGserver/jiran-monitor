package com.igng.tokenmonitor.android.ui

import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.activity.ComponentActivity
import androidx.compose.runtime.*
import com.igng.tokenmonitor.android.ui.more.PricingEditorDialog
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.window.layout.FoldingFeature.Orientation
import androidx.window.testing.layout.FoldingFeature
import androidx.window.testing.layout.TestWindowLayoutInfo
import androidx.window.testing.layout.WindowLayoutInfoPublisherRule
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class ReadingContinuityTest {
  @get:Rule(order = 0) val posture = WindowLayoutInfoPublisherRule()
  @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

  @Test fun priceDraftSurvivesFoldingAndUnfolding() {
    compose.setContent {
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Dark, ReduceMotionMode.Reduced) {
        AdaptiveNavigation("pricing", {}) {
          AdaptivePanes("pricing", companion = {}, extra = {}) {
            PricingEditorDialog(existing = null, onDismiss = {}, onSave = { _, _ -> })
          }
        }
      }
    }
    compose.onNodeWithText("保存").assertIsNotEnabled()
    compose.onAllNodes(hasSetTextAction())[0].performTextInput("studio-2")
    val feature = compose.runOnIdle {
      FoldingFeature(compose.activity, size = 20, orientation = Orientation.HORIZONTAL)
    }
    posture.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(feature)))
    compose.waitForIdle()
    compose.onNodeWithText("studio-2").assertIsDisplayed()
    posture.overrideWindowLayoutInfo(TestWindowLayoutInfo())
    compose.waitForIdle()
    compose.onNodeWithText("studio-2").assertIsDisplayed()
    // 0: model, 1–3: optional device/client/provider, 4–7: four prices.
    for (field in 4..7) {
      compose.onAllNodes(hasSetTextAction())[field].performScrollTo().performTextInput("0")
    }
    compose.onNodeWithText("保存").assertIsEnabled()
  }

  @Test fun pinnedDaySurvivesRollingHistoryAndNewValues() {
    val dates = mutableStateOf((1..3).map { HistoryDayDto(date = "2026-01-0$it", tokens = it.toDouble()) })
    compose.setContent {
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Reduced) {
        DailyTrendChart(dates.value, TrendMetric.Tokens)
      }
    }
    compose.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsProperties.ProgressBarRangeInfo)).performSemanticsAction(SemanticsActions.SetProgress) { it(1f) }
    compose.onNodeWithText("2026-01-02", substring = true).assertIsDisplayed()
    compose.runOnIdle {
      dates.value = (2..4).map { HistoryDayDto(date = "2026-01-0$it", tokens = it * 5.0) }
    }
    compose.onNodeWithText("2026-01-02  10 token").assertIsDisplayed()
  }

  @Test fun launcherCanInflateAllSmallAndLargeWidgetLayouts() {
    compose.runOnIdle {
      val context = compose.activity
      val density = context.resources.displayMetrics.density
      val layouts = listOf(
        R.layout.widget_today_small, R.layout.widget_today_medium,
        R.layout.widget_quota_small, R.layout.widget_quota_medium,
        R.layout.widget_trend_medium, R.layout.widget_models_medium, R.layout.widget_dashboard
      )
      fun measure(dp: Int) = View.MeasureSpec.makeMeasureSpec((dp * density).toInt(), View.MeasureSpec.EXACTLY)
      for (layout in layouts) {
        val root = RemoteViews(context.packageName, layout).apply(context, FrameLayout(context))
        val small = layout == R.layout.widget_today_small || layout == R.layout.widget_quota_small
        root.measure(measure(if (small) 120 else 250), measure(if (layout == R.layout.widget_dashboard) 250 else 130))
        root.layout(0, 0, root.measuredWidth, root.measuredHeight)
        val refresh = root.findViewById<View>(R.id.widget_refresh)
        if (refresh != null) {
          assertTrue(refresh.width >= 48 * density && refresh.height >= 48 * density)
        }
      }
    }
  }
}
