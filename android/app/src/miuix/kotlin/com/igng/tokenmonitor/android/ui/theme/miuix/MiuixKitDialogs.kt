package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarDuration as AppDuration
import androidx.compose.material3.SnackbarHostState as AppMessages
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import kotlinx.coroutines.delay
import top.yukonga.miuix.kmp.basic.Card
import top.yukonga.miuix.kmp.basic.Snackbar
import top.yukonga.miuix.kmp.basic.SnackbarData
import top.yukonga.miuix.kmp.basic.SnackbarDefaults
import top.yukonga.miuix.kmp.basic.SnackbarDuration
import top.yukonga.miuix.kmp.basic.SnackbarHost
import top.yukonga.miuix.kmp.basic.SnackbarHostState
import top.yukonga.miuix.kmp.basic.SnackbarResult
import top.yukonga.miuix.kmp.basic.SnackbarVisuals
import top.yukonga.miuix.kmp.basic.Text
import top.yukonga.miuix.kmp.window.WindowDialog

/** The application owns the queue. An externally dismissed message cannot outlive its entry. */
@Composable
internal fun MiuixMessageHost(host: AppMessages) {
  val entry = host.currentSnackbarData ?: return
  val colors = MaterialTheme.colorScheme
  val surface = SnackbarDefaults.snackbarColors(
    containerColor = colors.surfaceContainerLow, contentColor = colors.onSurface,
    actionContentColor = colors.primary, dismissActionContentColor = colors.onSurfaceVariant
  )
  key(entry) {
    val message = entry.visuals
    val duration = when (message.duration) {
      AppDuration.Short -> SnackbarDuration.Short
      AppDuration.Long -> SnackbarDuration.Long
      AppDuration.Indefinite -> SnackbarDuration.Indefinite
    }
    if (!motionEnabled()) {
      // The kit host always slides new entries. Render the same snackbar immediately
      // and use the platform's accessible timeout for the shared queue.
      val accessibility = LocalAccessibilityManager.current
      val data = remember(entry) {
        object : SnackbarData {
          override val visuals = SnackbarVisuals(message.message, message.actionLabel, message.withDismissAction, duration)
          override suspend fun dismiss() = entry.dismiss()
          override suspend fun performAction() = entry.performAction()
        }
      }
      Snackbar(data, modifier = Modifier.padding(bottom = 12.dp), colors = surface)
      LaunchedEffect(entry, accessibility) {
        if (message.duration != AppDuration.Indefinite) {
          val timeout = if (message.duration == AppDuration.Long) 10000L else 4000L
          delay(accessibility?.calculateRecommendedTimeoutMillis(
            originalTimeoutMillis = timeout, containsIcons = true, containsText = true,
            containsControls = message.actionLabel != null || message.withDismissAction
          ) ?: timeout)
          entry.dismiss()
        }
      }
    } else {
      val messages = remember { SnackbarHostState() }
      SnackbarHost(messages) { data -> Snackbar(data, colors = surface) }
      LaunchedEffect(entry) {
        val result = messages.showSnackbar(message.message, message.actionLabel, message.withDismissAction, duration)
        if (result == SnackbarResult.ActionPerformed) entry.performAction() else entry.dismiss()
      }
    }
  }
}

@Composable
internal fun MiuixFormDialog(
  onDismissRequest: () -> Unit, modifier: Modifier, title: String?, subtitle: String?,
  confirmText: String?, onConfirm: (() -> Unit)?, dismissText: String?, body: @Composable ColumnScope.() -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val contents: @Composable () -> Unit = {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
      val scale = LocalDensity.current.fontScale
      val stack = maxWidth < 260.dp * scale ||
        ((confirmText?.length ?: 0) + (dismissText?.length ?: 0)) * 16 * scale + 86 > maxWidth.value
      val actions: @Composable () -> Unit = {
        if (confirmText != null || dismissText != null) {
          val buttons: @Composable (Modifier) -> Unit = { width ->
            if (dismissText != null) ActionButton(
              dismissText, onDismissRequest, width, variant = ActionStyle.Subtle
            )
            if (confirmText != null) ActionButton(
              confirmText, { onConfirm?.invoke() }, width, enabled = onConfirm != null
            )
          }
          if (stack) Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            buttons(Modifier.fillMaxWidth())
          } else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            buttons(Modifier.weight(1f))
          }
        }
      }
      // A software keyboard can leave less height than two large buttons. In that case
      // scroll them with the editor instead of pinning them over the focused field.
      val pin = maxHeight >= (if (stack) 252.dp else 196.dp) * scale
      Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(
          Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          if (title != null) Text(title, Modifier.fillMaxWidth().semantics { heading() },
            textAlign = TextAlign.Center, style = MaterialTheme.typography.titleLarge, color = colors.onSurface)
          if (subtitle != null) Text(subtitle, Modifier.fillMaxWidth(), textAlign = TextAlign.Center,
            style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
          body()
          if (!pin) actions()
        }
        if (pin) actions()
      }
    }
  }
  if (motionEnabled()) {
    WindowDialog(
      show = true, modifier = modifier, backgroundColor = colors.surfaceContainerLow,
      onDismissRequest = onDismissRequest, insideMargin = DpSize(20.dp, 20.dp), content = contents
    )
  } else {
    // WindowDialog 0.9.1 has no animation switch. Keep a real kit surface in
    // a platform window when the user requests immediate transitions.
    Dialog(onDismissRequest, DialogProperties(usePlatformDefaultWidth = false)) {
      Box(Modifier.safeDrawingPadding().imePadding().padding(16.dp), contentAlignment = Alignment.Center) {
        Card(modifier.widthIn(max = 520.dp).fillMaxWidth(), cornerRadius = 32.dp, insideMargin = PaddingValues(20.dp)) {
          contents()
        }
      }
    }
  }
}
