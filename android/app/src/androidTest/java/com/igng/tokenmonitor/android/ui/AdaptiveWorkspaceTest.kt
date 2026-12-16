package com.igng.tokenmonitor.android.ui

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.window.layout.FoldingFeature.Orientation
import androidx.window.testing.layout.FoldingFeature
import androidx.window.testing.layout.TestWindowLayoutInfo
import androidx.window.testing.layout.WindowLayoutInfoPublisherRule
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class AdaptiveWorkspaceTest {
  @get:Rule(order = 0) val posture = WindowLayoutInfoPublisherRule()
  @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

  @Test fun changingHingeKeepsTheSelectedDetailAndAvoidsOcclusion() {
    compose.setContent {
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Reduced) {
        AdaptiveNavigation("device/{id}", {}) {
          AdaptivePanes("device", companion = {
            Box(Modifier.fillMaxSize().testTag("list"))
          }, extra = {}) {
            var selected by rememberSaveable { mutableStateOf(false) }
            Box(Modifier.fillMaxSize().testTag("detail")) {
              Button(onClick = { selected = true }) { Text(if (selected) "Studio" else "Select") }
            }
          }
        }
      }
    }
    compose.onNodeWithText("Select").performClick()
    compose.onNodeWithText("Studio").assertIsDisplayed()
    for (orientation in listOf(Orientation.VERTICAL, Orientation.HORIZONTAL)) {
      val fold = compose.runOnIdle {
        FoldingFeature(compose.activity, size = 20, orientation = orientation)
      }
      posture.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(fold)))
      compose.waitUntil(8000) {
        val panes = compose.onAllNodes(hasTestTag("list") or hasTestTag("detail")).fetchSemanticsNodes()
        panes.size == 2 && panes.all {
          val bounds = it.boundsInWindow
          if (orientation == Orientation.VERTICAL)
            bounds.right <= fold.bounds.left || bounds.left >= fold.bounds.right
          else bounds.bottom <= fold.bounds.top || bounds.top >= fold.bounds.bottom
        }
      }
      compose.onNodeWithText("Studio").assertExists("Lost selection on $orientation").assertIsDisplayed()
      for (tag in listOf("detail", "list")) {
        val rect = compose.onNodeWithTag(tag).assertIsDisplayed().fetchSemanticsNode().boundsInWindow
        assertTrue(rect.width > 0 && rect.height > 0)
      }
    }
    posture.overrideWindowLayoutInfo(TestWindowLayoutInfo())
    compose.waitForIdle()
    compose.onNodeWithText("Studio").assertIsDisplayed()
  }
}
