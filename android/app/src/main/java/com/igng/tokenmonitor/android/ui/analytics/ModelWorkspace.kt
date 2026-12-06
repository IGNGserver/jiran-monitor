package com.igng.tokenmonitor.android.ui.analytics

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.NormalizedSessionRow
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.FluentButton
import com.igng.tokenmonitor.android.ui.components.FluentButtonVariant
import com.igng.tokenmonitor.android.ui.components.FluentCheckMark
import com.igng.tokenmonitor.android.ui.components.FluentIconButton
import com.igng.tokenmonitor.android.ui.components.FluentIcons
import com.igng.tokenmonitor.android.ui.components.FluentListRow
import com.igng.tokenmonitor.android.ui.components.FluentSegmentedControl
import com.igng.tokenmonitor.android.ui.components.FluentTextField
import com.igng.tokenmonitor.android.ui.components.FluentTopBar
import com.igng.tokenmonitor.android.ui.components.SegmentedTokenBar
import com.igng.tokenmonitor.android.ui.components.fluentClickable
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.FluentElevationDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentShapeDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentSpacingDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentTypeRamp
import com.igng.tokenmonitor.android.ui.theme.LocalFluentColors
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
    val colors = LocalFluentColors.current
    val haptics = rememberAppHaptics()
    AppCard(modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)) {
      Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Text(
          stringResource(R.string.model_results, rows.size),
          style = FluentTypeRamp.title3,
          color = colors.neutralForeground1,
          modifier = Modifier.weight(1f)
        )
        FluentButton(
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
            FluentButtonVariant.Subtle
          } else {
            FluentButtonVariant.Quiet
          }
        )
      }
      if (compareMode) {
        Spacer(Modifier.height(FluentSpacingDefaults.xs))
        Text(
          stringResource(R.string.model_compare_hint, selectedModels.size),
          style = FluentTypeRamp.caption1,
          color = colors.brandForeground1
        )
      }
      Spacer(Modifier.height(FluentSpacingDefaults.s))
      FluentTextField(
        value = query,
        onValueChange = { onQueryChange(it.take(256)) },
        label = "",
        placeholder = stringResource(R.string.model_search),
        clearable = true
      )
      Spacer(Modifier.height(FluentSpacingDefaults.s))
      FluentSegmentedControl(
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
      val colors = LocalFluentColors.current
      AppCard {
        Text(
          stringResource(R.string.model_no_results),
          style = FluentTypeRamp.body2,
          color = colors.neutralForeground2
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
      FluentListRow(
        primary = row.name,
        secondary = subtitle,
        tertiary = row.outputTokens?.let {
          stringResource(R.string.model_output_value, formatTokensShort(it))
        },
        leading = if (compareMode) {
          {
            FluentCheckMark(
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
        val colors = LocalFluentColors.current
        Text(
          stringResource(R.string.model_results_capped),
          style = FluentTypeRamp.caption1,
          color = colors.neutralForeground3,
          modifier = Modifier.padding(top = FluentSpacingDefaults.s)
        )
      }
    }
  }
}

/**
 * Compact docked action strip shown only while comparison mode is active (or models
 * are actively staged for comparison), keeping the model list uncluttered at rest.
 */
@Composable
fun ModelCompareDockBar(
  selectedCount: Int,
  matchedCount: Int,
  onClear: () -> Unit,
  onStartCompare: () -> Unit,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  val haptics = rememberAppHaptics()
  val shape = FluentShapeDefaults.largeCorner
  Row(
    modifier
      .fillMaxWidth()
      .padding(horizontal = FluentSpacingDefaults.l, vertical = FluentSpacingDefaults.s)
      .shadow(FluentElevationDefaults.level8, shape, clip = false)
      .clip(shape)
      .background(colors.surfaceFlyout)
      .border(0.5.dp, colors.neutralStroke2, shape)
      .padding(horizontal = FluentSpacingDefaults.m, vertical = FluentSpacingDefaults.s),
    horizontalArrangement = Arrangement.SpaceBetween,
    verticalAlignment = Alignment.CenterVertically
  ) {
    Column(Modifier.weight(1f)) {
      Text(
        "已选 $selectedCount/$MAX_COMPARE_MODELS 个模型",
        style = FluentTypeRamp.body2,
        fontWeight = FontWeight.SemiBold,
        color = colors.neutralForeground1,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
      Text(
        if (matchedCount >= 2) "可并排查看指标与效率对比" else "至少选择 2 个模型开始对比",
        style = FluentTypeRamp.caption2,
        color = colors.neutralForeground3,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
    }
    if (selectedCount > 0) {
      FluentButton(
        label = stringResource(R.string.model_compare_clear),
        onClick = {
          haptics.perform(HapticEvent.Tap)
          onClear()
        },
        variant = FluentButtonVariant.Quiet
      )
    }
    Spacer(Modifier.width(FluentSpacingDefaults.xs))
    FluentButton(
      label = stringResource(R.string.model_compare_start, matchedCount),
      onClick = {
        haptics.perform(HapticEvent.Confirm)
        onStartCompare()
      },
      enabled = matchedCount >= 2
    )
  }
}

/**
 * Dedicated full-screen secondary view for side-by-side model comparison.
 *
 * Uses a frozen leading metric column paired with horizontally scrollable model
 * columns, right-aligned values, and subtle highlight on each row's leading value.
 */
@Composable
fun ModelCompareScreen(
  state: HubUiState,
  onBack: () -> Unit,
  onRemoveModel: (String) -> Unit,
  onClearAll: () -> Unit,
  onOpenModel: (String) -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = LocalFluentColors.current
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
  val scrollState = rememberScrollState()
  val scrolled = rememberScrolledFlag(scrollState)

  Column(Modifier.fillMaxSize()) {
    FluentTopBar(
      title = stringResource(R.string.model_compare_title),
      subtitle = scopePeriodLabel(state),
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      scrolled = scrolled,
      actions = {
        if (state.comparisonModels.isNotEmpty()) {
          FluentButton(
            label = stringResource(R.string.model_compare_clear),
            onClick = {
              haptics.perform(HapticEvent.Tap)
              onClearAll()
            },
            variant = FluentButtonVariant.Quiet
          )
        }
      }
    )

    if (compared.size < 2) {
      EmptyState(
        title = "未达到对比数量",
        text = stringResource(R.string.model_compare_empty),
        icon = FluentIcons.ChartMultiple,
        actionLabel = "返回选择模型",
        onAction = onBack
      )
      return@Column
    }

    Column(
      Modifier
        .fillMaxSize()
        .verticalScroll(scrollState)
        .padding(
          horizontal = FluentSpacingDefaults.l,
          vertical = FluentSpacingDefaults.m
        ),
      verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
    ) {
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

      val headerHeight = 64.dp
      val rowHeight = 48.dp
      val labelColWidth = 108.dp
      val valueColWidth = 136.dp
      val hScroll = rememberScrollState()

      AppCard(contentPadding = 0.dp) {
        Row(Modifier.fillMaxWidth()) {
          // Frozen leading metric-name column.
          Column(
            Modifier
              .width(labelColWidth)
              .background(colors.neutralLayerInner)
          ) {
            Box(
              Modifier
                .fillMaxWidth()
                .height(headerHeight)
                .padding(horizontal = FluentSpacingDefaults.m),
              contentAlignment = Alignment.CenterStart
            ) {
              Text(
                stringResource(R.string.model_metric),
                style = FluentTypeRamp.caption1,
                fontWeight = FontWeight.SemiBold,
                color = colors.neutralForeground2,
                maxLines = 1
              )
            }
            metricSpecs.forEach { spec ->
              Box(
                Modifier
                  .fillMaxWidth()
                  .height(0.5.dp)
                  .background(colors.neutralStroke3)
              )
              Box(
                Modifier
                  .fillMaxWidth()
                  .height(rowHeight)
                  .padding(horizontal = FluentSpacingDefaults.m),
                contentAlignment = Alignment.CenterStart
              ) {
                Text(
                  spec.label,
                  style = FluentTypeRamp.caption1,
                  color = colors.neutralForeground2,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis
                )
              }
            }
          }

          Box(
            Modifier
              .width(0.5.dp)
              .height(headerHeight + rowHeight * metricSpecs.size + (0.5.dp * metricSpecs.size))
              .background(colors.neutralStroke3)
          )

          // Horizontally scrollable model columns.
          Column(
            Modifier
              .weight(1f)
              .horizontalScroll(hScroll)
          ) {
            Row {
              compared.forEach { model ->
                val interaction = remember(model.name) { MutableInteractionSource() }
                Row(
                  Modifier
                    .width(valueColWidth)
                    .height(headerHeight)
                    .padding(start = FluentSpacingDefaults.m, end = FluentSpacingDefaults.xs),
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Text(
                    model.name,
                    style = FluentTypeRamp.caption1,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.brandForeground1,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                      .weight(1f)
                      .clip(FluentShapeDefaults.controlCorner)
                      .fluentClickable(
                        interaction = interaction,
                        onClick = {
                          haptics.perform(HapticEvent.Tap)
                          onOpenModel(model.name)
                        },
                        role = Role.Button
                      )
                      .padding(vertical = FluentSpacingDefaults.xs)
                  )
                  FluentIconButton(
                    icon = FluentIcons.Dismiss,
                    contentDescription = "移出 ${model.name}",
                    onClick = {
                      haptics.perform(HapticEvent.Tap)
                      onRemoveModel(model.name)
                    },
                    tint = colors.neutralForeground3,
                    targetSize = 36.dp,
                    iconSize = 14.dp
                  )
                }
              }
            }
            metricSpecs.forEach { spec ->
              val numbers = compared.map { spec.numeric(it) }
              val maxVal = numbers.filterNotNull().maxOrNull()
              val hasDistinctLeader = maxVal != null && maxVal > 0.0 &&
                numbers.count { it != null && it == maxVal } < compared.size
              Box(
                Modifier
                  .width(valueColWidth * compared.size)
                  .height(0.5.dp)
                  .background(colors.neutralStroke3)
              )
              Row {
                compared.forEachIndexed { idx, model ->
                  val isLeader = hasDistinctLeader && numbers[idx] != null && numbers[idx] == maxVal
                  Box(
                    Modifier
                      .width(valueColWidth)
                      .height(rowHeight)
                      .padding(horizontal = FluentSpacingDefaults.m),
                    contentAlignment = Alignment.CenterEnd
                  ) {
                    Text(
                      spec.format(model),
                      style = FluentTypeRamp.body2,
                      fontWeight = if (isLeader) FontWeight.SemiBold else FontWeight.Normal,
                      color = if (isLeader) colors.brandForeground1 else colors.neutralForeground1,
                      textAlign = TextAlign.End,
                      maxLines = 1,
                      overflow = TextOverflow.Ellipsis
                    )
                  }
                }
              }
            }
          }
        }
      }

      Text(
        "提示：品牌色高亮表示该行最高值；点击模型名可查看完整详情。「—」表示当前数据源未提供该项成分拆解。",
        style = FluentTypeRamp.caption1,
        color = colors.neutralForeground3
      )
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
  val colors = LocalFluentColors.current
  val parts = listOfNotNull(
    row.inputTokens?.let { "输入" to it },
    row.outputTokens?.let { "输出" to it },
    row.cacheReadTokens?.let { "缓存读取" to it },
    row.cacheWriteTokens?.let { "缓存写入" to it }
  )
  if (parts.isNotEmpty()) SegmentedTokenBar(parts)
  if (parts.size < 4) {
    if (parts.isNotEmpty()) Spacer(Modifier.height(FluentSpacingDefaults.s))
    Text(
      stringResource(R.string.model_components_unknown),
      style = FluentTypeRamp.caption1,
      color = colors.neutralForeground3
    )
  }
}

internal fun modelSessionsFor(state: HubUiState): List<NormalizedSessionRow> {
  if (state.analyticsPeriod.needsRange) return emptyList()
  val capabilities = state.authorization?.capabilities
  val fromSnapshot = capabilities?.sessionList != true ||
    (state.deviceFilter != null && capabilities.sessionQuery != true)
  return if (fromSnapshot || state.sessionsPeriod == state.analyticsPeriod.name.lowercase()) {
    state.normalizedSessionRows()
  } else emptyList()
}
