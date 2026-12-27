package com.igng.tokenmonitor.android.ui.components

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import com.igng.tokenmonitor.android.data.model.LimitsDto
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitMenu
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import kotlinx.coroutines.delay

@Composable
internal fun rememberActiveLimits(limits: LimitsDto?): LimitsDto? {
  // Android pauses delayed work during deep sleep. Recheck wall time on resume.
  val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
  var active by remember(limits, lifecycle) { mutableStateOf(activeLimits(limits, System.currentTimeMillis())) }
  LaunchedEffect(limits, lifecycle) {
    while (true) {
      val deadline = active.nextBoundaryMs ?: break
      delay((deadline - System.currentTimeMillis()).coerceAtLeast(1L))
      active = activeLimits(limits, System.currentTimeMillis())
    }
  }
  return active.limits
}

internal class QuotaPage(
  val projection: QuotaProjection,
  val selectSource: (String) -> Unit,
  val selectProvider: (String) -> Unit
)

internal val LocalQuotaPage = compositionLocalOf<QuotaPage?> { null }

@Composable
internal fun rememberQuotaPage(limits: LimitsDto?): QuotaPage {
  val accounts = rememberActiveLimits(limits)?.providers.orEmpty()
  var source by rememberSaveable { mutableStateOf("") }
  var provider by rememberSaveable { mutableStateOf("") }
  val projection = remember(accounts, source, provider) { projectQuotas(accounts, source, provider) }
  LaunchedEffect(projection, limits != null) {
    if (limits != null) {
      source = projection.sourceFilter
      provider = projection.providerFilter
    }
  }
  return QuotaPage(projection, { source = it }, { provider = it })
}

@Composable
internal fun QuotaFilters(page: QuotaPage, modifier: Modifier = Modifier) {
  val projection = page.projection
  Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Space.s)) {
    val providers = projection.providers.map { it to providerDisplayName(it) }
    QuotaMenu(listOf("" to "全部提供商") + providers, projection.providerFilter, page.selectProvider, Modifier.weight(1f))
    QuotaMenu(listOf("" to "全部来源") + projection.sources, projection.sourceFilter, page.selectSource, Modifier.weight(1f))
  }
}

@Composable
private fun QuotaMenu(
  options: List<Pair<String, String>>, selected: String, onSelect: (String) -> Unit, modifier: Modifier
) {
  var open by remember { mutableStateOf(false) }
  val coui = LocalCouiColors.current
  val label = options.first { it.first == selected }.second
  Box(modifier) {
    ActionButton(label, { open = true }, variant = ActionStyle.Subtle, filledWidth = true,
      leadingIcon = Symbols.ChevronDown)
    if (coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      CouiKitMenu(open, { open = false }, options, selected, onSelect, coui)
    } else {
      DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
        options.forEach { (id, name) ->
          DropdownMenuItem(
            text = { Text(name, maxLines = 2, overflow = TextOverflow.Ellipsis) },
            trailingIcon = { if (id == selected) SelectionCheck(true) },
            onClick = { open = false; onSelect(id) }
          )
        }
      }
    }
  }
}
