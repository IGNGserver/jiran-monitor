package com.igng.tokenmonitor.android.ui.analytics

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import android.os.Build
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.NormalizedSessionRow
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.SelectionCheck
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.FormField
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.SegmentedTokenBar
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitProgressBar
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageSubtitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiFloatingChromeShadow
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll
import java.util.Locale

private const val MAX_VISIBLE_MODELS = 100
private const val MAX_COMPARE_MODELS = 4

/**
 * Virtualized model list items appended directly to the analytics [LazyColumn].
 *
 * Default browsing keeps every row focused on name, tokens, cost and drill-in with
 * zero per-row comparison chrome. Comparison enters on demand via the header action
 * (or from Model Detail), swapping in leading checkboxes and a docked action bar.
 */
fun LazyListScope.modelWorkspaceItems(
  rows: List<ModelAnalyticsRow>,
  query: String,
  onQueryChange: (String) -> Unit,
  sort: ModelSort,
  onSortChange: (ModelSort) -> Unit,
  compareMode: Boolean,
  onToggleCompareMode: () -> Unit,
  selectedModels: Set<String>,
  onToggleComparison: (String) -> Unit,
  onOpenDetail: (String) -> Unit
) {
  item(key = "model-controls") {
    val colors = MaterialTheme.colorScheme
    val haptics = rememberAppHaptics()
    AppCard(modifier = Modifier.padding(bottom = Space.m)) {
      Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Text(
          stringResource(R.string.model_results, rows.size),
          style = MaterialTheme.typography.titleMediumEmphasized,
          color = colors.onSurface,
          modifier = Modifier.weight(1f)
        )
        ActionButton(
          label = when {
            compareMode -> stringResource(R.string.model_compare_exit)
            selectedModels.isNotEmpty() -> stringResource(R.string.model_compare_action_count, selectedModels.size)
            else -> stringResource(R.string.model_compare_action)
          },
          onClick = {
            haptics.perform(HapticEvent.Selection)
            onToggleCompareMode()
          },
          variant = if (compareMode || selectedModels.isNotEmpty()) {
            ActionStyle.Subtle
          } else {
            ActionStyle.Quiet
          }
        )
      }
      if (compareMode) {
        Spacer(Modifier.height(Space.xs))
        Text(
          stringResource(R.string.model_compare_hint, selectedModels.size),
          style = MaterialTheme.typography.bodySmall,
          color = colors.primary
        )
      }
      Spacer(Modifier.height(Space.s))
      FormField(
        value = query,
        onValueChange = { onQueryChange(it.take(256)) },
        label = "",
        placeholder = stringResource(R.string.model_search),
        clearable = true
      )
      Spacer(Modifier.height(Space.s))
      OptionGroup(
        options = listOf(
          stringResource(R.string.sort_tokens),
          stringResource(R.string.sort_cost),
          stringResource(R.string.model_input),
          stringResource(R.string.model_output),
          stringResource(R.string.sort_name)
        ),
        selectedIndex = sort.ordinal,
        onSelect = {
          haptics.perform(HapticEvent.Selection)
          onSortChange(ModelSort.entries[it])
        }
      )
    }
  }

  val visible = rows.take(MAX_VISIBLE_MODELS)
  if (visible.isEmpty()) {
    item(key = "model-empty") {
      val colors = MaterialTheme.colorScheme
      AppCard {
        Text(
          stringResource(R.string.model_no_results),
          style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurfaceVariant
        )
      }
    }
  } else {
    itemsIndexed(
      items = visible,
      key = { _, row -> "model-row-${row.name}" }
    ) { index, row ->
      val cost = rememberCostFormatter()
      val haptics = rememberAppHaptics()
      val selected = row.name in selectedModels
      val canSelectMore = selected || selectedModels.size < MAX_COMPARE_MODELS
      val subtitle = if (row.devices.isNotEmpty()) {
        stringResource(R.string.model_client_device_count, row.clients.size, row.devices.size)
      } else {
        stringResource(R.string.model_client_count, row.clients.size)
      }
      DataRow(
        primary = row.name,
        onLongClick = if (!compareMode && canSelectMore) ({
          haptics.perform(HapticEvent.Selection)
          onToggleCompareMode()
          if (!selected) onToggleComparison(row.name)
        }) else null,
        secondary = subtitle,
        tertiary = row.outputTokens?.let {
          stringResource(R.string.model_output_value, formatTokensShort(it))
        },
        leading = if (compareMode) {
          {
            SelectionCheck(
              checked = selected,
              enabled = canSelectMore
            )
          }
        } else null,
        trailingPrimary = formatTokensShort(row.tokens),
        trailingSecondary = row.costUsd?.let { cost.format(it, compact = true) } ?: "—",
        disclosure = !compareMode,
        dividerAbove = index > 0,
        groupPosition = listGroupPosition(index, visible.size),
        onClick = {
          if (compareMode) {
            if (canSelectMore) {
              haptics.perform(HapticEvent.Selection)
              onToggleComparison(row.name)
            }
          } else {
            haptics.perform(HapticEvent.Tap)
            onOpenDetail(row.name)
          }
        }
      )
    }
    if (rows.size > MAX_VISIBLE_MODELS) {
      item(key = "model-capped") {
        val colors = MaterialTheme.colorScheme
        Text(
          stringResource(R.string.model_results_capped),
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant,
          modifier = Modifier.padding(top = Space.s)
        )
      }
    }
  }
}

/**
 * Compact docked action strip shown only while comparison mode is active (or models
 * are actively staged for comparison), keeping the model list uncluttered at rest.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun ModelCompareDockBar(
  selectedCount: Int,
  matchedCount: Int,
  onClear: () -> Unit,
  onStartCompare: () -> Unit,
  modifier: Modifier = Modifier
) {
  val coui = LocalCouiColors.current
  if (coui != null) {
    Box(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
      Row(
        modifier = Modifier
          .couiFloatingChromeShadow(isDark = coui.isDark, prominent = true)
          .clip(CircleShape)
          .background(coui.floatingBarSurface, CircleShape)
          .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
      ) {
        IconAction(Symbols.Dismiss, stringResource(R.string.model_compare_clear), onClear)
        Spacer(Modifier.width(4.dp))
        Text(
          "$selectedCount / $MAX_COMPARE_MODELS",
          style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum"),
          color = coui.labelPrimary
        )
        Spacer(Modifier.width(14.dp))
        ActionButton("对比", onStartCompare, enabled = matchedCount >= 2)
      }
    }
    return
  }
  Box(modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
    val actions: @Composable RowScope.() -> Unit = {
      IconAction(Symbols.Dismiss, stringResource(R.string.model_compare_clear), onClear)
      Text("$selectedCount / $MAX_COMPARE_MODELS", style = MaterialTheme.typography.labelLarge)
      Spacer(Modifier.width(12.dp))
      ActionButton("对比", onStartCompare, enabled = matchedCount >= 2)
    }
    val pages = LocalComponentStyle.current.presentation.pages
    if (pages != null) pages.FloatingToolbar(actions)
    else androidx.compose.material3.HorizontalFloatingToolbar(expanded = true) { actions() }
  }
}

@Composable
fun ModelCompareScreen(
  state: HubUiState,
  onBack: () -> Unit,
  onRemoveModel: (String) -> Unit,
  onClearAll: () -> Unit,
  onOpenModel: (String) -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  val haptics = rememberAppHaptics()
  val period = ScopePeriod.resolve(state)
  val devicePeriods = devicePeriodsForKind(
    devices = state.devices,
    deviceDetails = state.deviceDetails,
    kind = state.analyticsPeriod,
    deviceFilter = state.deviceFilter
  )
  val allRows = remember(period, state.sessions, state.analyticsPeriod, devicePeriods) {
    buildModelRows(period, modelSessionsFor(state), devicePeriods)
  }
  val compared = remember(state.comparisonModels, allRows) {
    state.comparisonModels.mapNotNull { name -> allRows.firstOrNull { it.name == name } }
  }
  val coui = LocalCouiColors.current
  val scrollState = rememberScrollState()
  val scrolled = rememberScrolledFlag(scrollState)
  val subtitle = scopePeriodLabel(state)

  val renderCompareBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    if (compared.size < 2) {
      Box(
        if (innerPadding != null) Modifier.fillMaxSize().padding(innerPadding) else Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
      ) {
        EmptyState(
          title = "未达到对比数量",
          text = stringResource(R.string.model_compare_empty),
          icon = Symbols.ChartMultiple,
          actionLabel = "返回选择模型",
          onAction = onBack
        )
      }
    } else {
      Column(
        if (innerPadding != null) {
          Modifier
            .fillMaxSize()
            .couiScroll(scrollState)
            .padding(innerPadding)
            .padding(start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
        } else {
          Modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(
              horizontal = Space.l,
              vertical = Space.m
            )
        },
        verticalArrangement = Arrangement.spacedBy(Space.m)
      ) {
        if (innerPadding != null) {
          CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
        }
      val metricSpecs = listOf(
        CompareMetricSpec(
          label = stringResource(R.string.sort_tokens),
          format = { formatTokensShort(it.tokens) },
          numeric = { it.tokens.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.sort_cost),
          format = { row -> row.costUsd?.let { cost.format(it, compact = true) } ?: "—" },
          numeric = { it.costUsd }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_cost_per_million),
          format = { row -> row.costPerMillionUsd?.let { cost.format(it, compact = true) } ?: "—" },
          numeric = { it.costPerMillionUsd }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_input),
          format = { it.inputTokens?.let(::formatTokensShort) ?: "—" },
          numeric = { it.inputTokens?.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_output),
          format = { it.outputTokens?.let(::formatTokensShort) ?: "—" },
          numeric = { it.outputTokens?.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_cache_read),
          format = { it.cacheReadTokens?.let(::formatTokensShort) ?: "—" },
          numeric = { it.cacheReadTokens?.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_cache_write),
          format = { it.cacheWriteTokens?.let(::formatTokensShort) ?: "—" },
          numeric = { it.cacheWriteTokens?.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_cache_hit),
          format = { row -> row.cacheHitPercent?.let { String.format(Locale.US, "%.1f%%", it) } ?: "—" },
          numeric = { it.cacheHitPercent }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_clients),
          format = { "${it.clients.size}" },
          numeric = { it.clients.size.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_devices),
          format = { if (it.devices.isNotEmpty()) "${it.devices.size}" else "—" },
          numeric = { it.devices.size.takeIf { c -> c > 0 }?.toDouble() }
        ),
        CompareMetricSpec(
          label = stringResource(R.string.model_sessions),
          format = { "${it.sessions.size}" },
          numeric = { it.sessions.size.toDouble() }
        )
      )

      val palette = com.igng.tokenmonitor.android.ui.theme.chartPalette
      compared.forEachIndexed { index, model ->
        DataRow(primary = model.name, onClick = { onOpenModel(model.name) },
          leading = { Text((index + 1).toString(), style = MaterialTheme.typography.titleLarge) },
          trailing = {
            IconAction(Symbols.Dismiss, "移出 ${model.name}", { onRemoveModel(model.name) })
          })
      }
      Text("点按模型名查看详情。横条表示同一指标的相对大小，— 表示暂无数据。",
        style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
      metricSpecs.forEach { spec ->
        val max = compared.mapNotNull(spec.numeric).maxOrNull()?.takeIf { it > 0 } ?: 1.0
        AppCard {
          SectionHeader(spec.label)
          val entry: @Composable (Int, ModelAnalyticsRow, Modifier) -> Unit = { i, model, item ->
            Column(item, verticalArrangement = Arrangement.spacedBy(4.dp)) {
              Text("${i + 1}  ${model.name}", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
              val value = spec.numeric(model)
              Text(if (value == null) "—" else spec.format(model), style = MaterialTheme.typography.titleMediumEmphasized)
              if (value != null) {
                val fraction = (value / max).toFloat().coerceIn(0f, 1f)
                val barColor = palette[i % palette.size]
                if (coui != null) {
                  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    CouiKitProgressBar(fraction = fraction, coui = coui, color = barColor, thickness = 6.dp)
                  } else {
                    Canvas(Modifier.fillMaxWidth().height(6.dp).clip(CircleShape)) {
                      val radius = CornerRadius(size.height / 2f, size.height / 2f)
                      drawRoundRect(color = coui.container8, cornerRadius = radius)
                      if (fraction > 0f) {
                        drawRoundRect(
                          color = barColor,
                          size = Size(size.width * fraction, size.height),
                          cornerRadius = radius
                        )
                      }
                    }
                  }
                } else {
                  LocalComponentStyle.current.presentation.components.ColoredMeter(
                    fraction, barColor, Modifier, MaterialTheme.colorScheme.surfaceContainerHighest
                  )
                }
              }
            }
          }
          androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
            if (maxWidth >= 148.dp * compared.size * androidx.compose.ui.platform.LocalDensity.current.fontScale) {
              Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                compared.forEachIndexed { i, model -> entry(i, model, Modifier.weight(1f)) }
              }
            } else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
              compared.forEachIndexed { i, model -> entry(i, model, Modifier.fillMaxWidth()) }
            }
          }
        }
      }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = stringResource(R.string.model_compare_title),
      scrollState = scrollState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      actions = {
        if (state.comparisonModels.isNotEmpty()) {
          ActionButton(
            label = stringResource(R.string.model_compare_clear),
            onClick = {
              haptics.perform(HapticEvent.Tap)
              onClearAll()
            },
            variant = ActionStyle.Quiet
          )
        }
      },
      content = renderCompareBody
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = stringResource(R.string.model_compare_title),
        subtitle = subtitle,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled,
        actions = {
          if (state.comparisonModels.isNotEmpty()) {
            ActionButton(
              label = stringResource(R.string.model_compare_clear),
              onClick = {
                haptics.perform(HapticEvent.Tap)
                onClearAll()
              },
              variant = ActionStyle.Quiet
            )
          }
        }
      )
      renderCompareBody(null)
    }
  }
}

private data class CompareMetricSpec(
  val label: String,
  val format: (ModelAnalyticsRow) -> String,
  val numeric: (ModelAnalyticsRow) -> Double?
)

@Composable
fun ModelTokenMix(row: ModelAnalyticsRow) {
  val colors = MaterialTheme.colorScheme
  val parts = listOfNotNull(
    row.inputTokens?.let { "输入" to it },
    row.outputTokens?.let { "输出" to it },
    row.cacheReadTokens?.let { "缓存读取" to it },
    row.cacheWriteTokens?.let { "缓存写入" to it }
  )
  if (parts.isNotEmpty()) SegmentedTokenBar(parts)
  if (parts.size < 4) {
    if (parts.isNotEmpty()) Spacer(Modifier.height(Space.s))
    Text(
      stringResource(R.string.model_components_unknown),
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurfaceVariant
    )
  }
}

internal fun modelSessionsFor(state: HubUiState): List<NormalizedSessionRow> {
  if (state.analyticsPeriod.needsRange) return emptyList()
  val capabilities = state.authorization?.capabilities
  val fromSnapshot = capabilities?.sessionList != true ||
    (state.deviceFilter != null && capabilities.sessionQuery != true)
  return if (fromSnapshot || state.sessionsPeriod.equals(state.analyticsPeriod.name, ignoreCase = true)) {
    state.normalizedSessionRows()
  } else emptyList()
}
