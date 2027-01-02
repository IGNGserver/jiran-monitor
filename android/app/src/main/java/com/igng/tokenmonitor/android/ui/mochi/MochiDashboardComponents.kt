package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.components.*
import kotlinx.collections.immutable.ImmutableList
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.anim.MochiSprings
import ui.feice.mochi.anim.mochiReduceMotion
import ui.feice.mochi.basic.*
import ui.feice.mochi.chart.*
import ui.feice.mochi.effect.content.MochiBlurVisibility
import ui.feice.mochi.effect.content.MochiCounterText
import ui.feice.mochi.effect.glow.mochiPressIndication
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.shape.MochiCapsule
import ui.feice.mochi.shape.MochiRoundedRectangle
import ui.feice.mochi.theme.MochiColorScheme
import ui.feice.mochi.theme.MochiDefaults
import ui.feice.mochi.theme.MochiTheme
import kotlin.math.roundToInt

/** Harmonized semantic tones tuned for both light and dark Mochi palettes. */
internal object MochiSemantic {
  fun positive(dark: Boolean): Color = if (dark) Color(0xFF4ADE80) else Color(0xFF16A34A)
  fun warning(dark: Boolean): Color = if (dark) Color(0xFFFBBF24) else Color(0xFFD97706)
  fun error(dark: Boolean): Color = if (dark) Color(0xFFF87171) else Color(0xFFDC2626)
  fun cost(dark: Boolean): Color = if (dark) Color(0xFF2DD4BF) else Color(0xFF0D9488)
  fun info(dark: Boolean): Color = if (dark) Color(0xFF60A5FA) else Color(0xFF2563EB)
  fun violet(dark: Boolean): Color = if (dark) Color(0xFFA78BFA) else Color(0xFF7C3AED)
  fun teal(dark: Boolean): Color = if (dark) Color(0xFF2DD4BF) else Color(0xFF0D9488)
  fun orange(dark: Boolean): Color = if (dark) Color(0xFFFB923C) else Color(0xFFEA580C)
  fun pink(dark: Boolean): Color = if (dark) Color(0xFFF472B6) else Color(0xFFDB2777)
}

internal fun mochiSeriesPalette(scheme: MochiColorScheme): List<Color> {
  val dark = scheme.isDark
  return listOf(
    scheme.primary,
    MochiSemantic.teal(dark),
    MochiSemantic.violet(dark),
    MochiSemantic.orange(dark),
    MochiSemantic.positive(dark),
    MochiSemantic.pink(dark),
    scheme.onSurfaceVariant
  ).distinct()
}

internal fun mochiSeriesColor(index: Int, scheme: MochiColorScheme): Color {
  val palette = mochiSeriesPalette(scheme)
  return palette[index.mod(palette.size)]
}

internal fun mochiSeverityColor(remainingPercent: Double, scheme: MochiColorScheme): Color = when {
  remainingPercent < 15.0 -> MochiSemantic.error(scheme.isDark)
  remainingPercent < 35.0 -> MochiSemantic.warning(scheme.isDark)
  else -> MochiSemantic.positive(scheme.isDark)
}

internal fun quotaStatusMeta(p: LimitProviderDto, scheme: MochiColorScheme): Triple<String, Color, Color> {
  val dark = scheme.isDark
  val (label, tint) = when (p.status?.lowercase()) {
    "unauthorized" -> "凭据失效" to MochiSemantic.error(dark)
    "ratelimited", "sourceratelimited" -> "请求受限" to MochiSemantic.warning(dark)
    "unavailable", "error" -> "获取失败" to MochiSemantic.error(dark)
    "notconfigured" -> "尚未配置" to scheme.onSurfaceVariant
    "ok", "active", "available" -> {
      if (p.lastKnown || p.stale) "上次已知" to MochiSemantic.warning(dark)
      else {
        val rem = limitingWindow(p)?.let(::windowUsedPercent)?.let { (100.0 - it).coerceIn(0.0, 100.0) }
        when {
          rem != null && rem <= 0.5 -> "已用尽" to MochiSemantic.error(dark)
          rem != null && rem < 15.0 -> "偏低" to MochiSemantic.warning(dark)
          else -> "正常" to MochiSemantic.positive(dark)
        }
      }
    }
    else -> {
      if (p.lastKnown || p.stale) "上次已知" to MochiSemantic.warning(dark)
      else (p.status ?: "未知") to scheme.onSurfaceVariant
    }
  }
  return Triple(label, tint, tint.copy(alpha = if (dark) 0.18f else 0.12f))
}

@Composable
internal fun mochiChartColors(scheme: MochiColorScheme): MochiChartColors =
  MochiChartDefaults.colors(palette = mochiSeriesPalette(scheme).toImmutableList())

/** Convenience tile icon matching Mochi Settings list style. */
@Composable
internal fun MochiTileIcon(
  icon: String,
  containerColor: Color,
  contentColor: Color = Color.White,
  size: Dp = MochiListDefaults.LeadingSize
) {
  MochiListIconTile(containerColor = containerColor, contentColor = contentColor, size = size) {
    MochiLucideIcon(icon, size = size * 0.62f, tint = contentColor)
  }
}

/** Compact capsule badge with optional status dot. */
@Composable
internal fun MochiStatusPill(
  label: String,
  tint: Color,
  containerColor: Color = tint.copy(alpha = if (MochiTheme.colorScheme.isDark) 0.18f else 0.12f),
  dot: Boolean = true,
  onClick: (() -> Unit)? = null,
  modifier: Modifier = Modifier
) {
  val clickMod = if (onClick != null) {
    Modifier.clickable(
      interactionSource = null,
      indication = mochiPressIndication(),
      role = Role.Button,
      onClick = onClick
    )
  } else Modifier
  Row(
    modifier = modifier
      .clip(MochiCapsule)
      .background(containerColor)
      .then(clickMod)
      .padding(horizontal = 9.dp, vertical = 4.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(5.dp)
  ) {
    if (dot) {
      Canvas(Modifier.size(6.dp)) { drawCircle(tint) }
    }
    Text(
      label,
      style = MochiTheme.textStyles.footnote.copy(fontWeight = FontWeight.SemiBold),
      color = tint,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

/** Consistent header inside a MochiListCard dashboard block. */
@Composable
internal fun MochiSectionCardHeader(
  title: String,
  subtitle: String? = null,
  badge: String? = null,
  actionLabel: String? = null,
  onAction: (() -> Unit)? = null,
  modifier: Modifier = Modifier
) {
  val scheme = MochiTheme.colorScheme
  Row(
    modifier = modifier.fillMaxWidth(),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.SpaceBetween
  ) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        Text(
          title,
          style = MochiTheme.textStyles.titleMedium.copy(fontWeight = FontWeight.SemiBold),
          color = scheme.onSurface,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        if (!badge.isNullOrBlank()) {
          Box(
            modifier = Modifier
              .clip(MochiCapsule)
              .background(MochiDefaults.fill())
              .padding(horizontal = 7.dp, vertical = 2.dp)
          ) {
            Text(
              badge,
              style = MochiTheme.textStyles.footnote.copy(
                fontWeight = FontWeight.Medium,
                fontFeatureSettings = "tnum"
              ),
              color = scheme.onSurfaceVariant,
              maxLines = 1
            )
          }
        }
      }
      if (!subtitle.isNullOrBlank()) {
        Text(
          subtitle,
          style = MochiTheme.textStyles.footnote,
          color = scheme.onSurfaceVariant,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
    if (actionLabel != null && onAction != null) {
      Spacer(Modifier.width(8.dp))
      Row(
        modifier = Modifier
          .clip(MochiCapsule)
          .clickable(
            interactionSource = null,
            indication = mochiPressIndication(),
            role = Role.Button,
            onClick = onAction
          )
          .padding(horizontal = 8.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp)
      ) {
        Text(
          actionLabel,
          style = MochiTheme.textStyles.footnote.copy(fontWeight = FontWeight.SemiBold),
          color = scheme.primary,
          maxLines = 1
        )
        MochiLucideIcon("chevron-right", size = 14.dp, tint = scheme.primary)
      }
    }
  }
}

/** Hero metric card with counter animation, precision toggle pill, and optional status badge. */
@Composable
internal fun MochiHeroMetricCard(
  label: String,
  tokens: Long,
  cost: Double?,
  modifier: Modifier = Modifier,
  precise: Boolean = false,
  onTogglePrecise: (() -> Unit)? = null,
  statusBadge: (@Composable () -> Unit)? = null,
  footer: (@Composable () -> Unit)? = null,
  cardWrapped: Boolean = true
) {
  val scheme = MochiTheme.colorScheme
  val money = rememberCostFormatter()
  val interaction = if (onTogglePrecise != null) {
    Modifier
      .clip(MochiRoundedRectangle(14.dp))
      .clickable(
        interactionSource = null,
        indication = mochiPressIndication(),
        role = Role.Button,
        onClickLabel = "切换精度",
        onClick = onTogglePrecise
      )
  } else Modifier

  val body: @Composable () -> Unit = {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .padding(
          horizontal = if (cardWrapped) 18.dp else 4.dp,
          vertical = if (cardWrapped) 16.dp else 6.dp
        ),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      if (label.isNotBlank() || statusBadge != null) {
        val reduce = mochiReduceMotion()
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween
        ) {
          if (label.isNotBlank()) {
            AnimatedContent(
              targetState = label,
              transitionSpec = {
                if (reduce) EnterTransition.None togetherWith ExitTransition.None
                else fadeIn(tween(180)) togetherWith fadeOut(tween(120))
              },
              label = "heroLabel",
              modifier = Modifier.weight(1f)
            ) { text ->
              Text(
                text = text,
                style = MochiTheme.textStyles.subhead.copy(
                  fontWeight = FontWeight.Medium,
                  fontFeatureSettings = "tnum"
                ),
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
          } else {
            Spacer(Modifier.weight(1f))
          }
          if (statusBadge != null) {
            Spacer(Modifier.width(8.dp))
            statusBadge()
          }
        }
      }

      Column(
        modifier = Modifier.fillMaxWidth().then(interaction).padding(vertical = 2.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
      ) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.Bottom,
          horizontalArrangement = Arrangement.SpaceBetween
        ) {
          MochiCounterText(
            value = tokens,
            style = MochiTheme.textStyles.largeTitle.copy(
              fontWeight = FontWeight.Bold,
              fontFeatureSettings = "tnum"
            ),
            format = { formatTokens(it, compact = !precise) },
            modifier = Modifier.weight(1f)
          )
          if (onTogglePrecise != null) {
            Spacer(Modifier.width(8.dp))
            Box(
              modifier = Modifier
                .clip(MochiCapsule)
                .background(MochiDefaults.fill())
                .padding(horizontal = 8.dp, vertical = 3.dp)
            ) {
              Text(
                if (precise) "精确" else "简略",
                style = MochiTheme.textStyles.footnote.copy(fontWeight = FontWeight.Medium),
                color = scheme.onSurfaceVariant
              )
            }
          }
        }
        Text(
          cost?.let { money.format(it) } ?: "费用未知",
          style = MochiTheme.textStyles.titleMedium.copy(
            fontWeight = FontWeight.Medium,
            fontFeatureSettings = "tnum"
          ),
          color = scheme.onSurfaceVariant
        )
      }

      if (footer != null) {
        MochiHorizontalDivider()
        footer()
      }
    }
  }
  if (cardWrapped) {
    MochiListCard(modifier = modifier.fillMaxWidth(), content = body)
  } else {
    Box(modifier = modifier.fillMaxWidth()) { body() }
  }
}

internal data class MochiMetricTile(
  val label: String,
  val value: String,
  val subtitle: String? = null,
  val accent: Color? = null,
  val onClick: (() -> Unit)? = null
)

/** Compact 2/3/4-column KPI tile card that gracefully narrows columns under large font scale. */
@Composable
internal fun MochiMetricGrid(
  items: List<MochiMetricTile>,
  modifier: Modifier = Modifier,
  columns: Int = 3,
  header: String? = null,
  subtitle: String? = null,
  footer: (@Composable () -> Unit)? = null,
  cardWrapped: Boolean = true
) {
  if (items.isEmpty()) return
  val scheme = MochiTheme.colorScheme
  val fontScale = LocalDensity.current.fontScale
  val effectiveCols = when {
    fontScale >= 1.5f -> minOf(columns, 2)
    fontScale >= 1.25f && columns >= 4 -> 2
    else -> columns.coerceAtLeast(1)
  }
  val tileShape = MochiRoundedRectangle(14.dp)
  val tileFill = if (cardWrapped) {
    if (scheme.isDark) scheme.onSurface.copy(alpha = 0.06f) else scheme.onSurface.copy(alpha = 0.045f)
  } else {
    MochiListDefaults.colors().container
  }

  val body: @Composable () -> Unit = {
    Column(
      modifier = Modifier.fillMaxWidth().padding(if (cardWrapped) 14.dp else 0.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      if (!header.isNullOrBlank()) {
        MochiSectionCardHeader(
          title = header,
          subtitle = subtitle,
          modifier = Modifier.padding(horizontal = 2.dp)
        )
      }
      items.chunked(effectiveCols).forEach { row ->
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          row.forEach { tile ->
            val clickMod = if (tile.onClick != null) {
              Modifier.clickable(
                interactionSource = null,
                indication = mochiPressIndication(),
                role = Role.Button,
                onClick = tile.onClick
              )
            } else Modifier
            Column(
              modifier = Modifier
                .weight(1f)
                .defaultMinSize(minHeight = 62.dp)
                .clip(tileShape)
                .background(tileFill)
                .then(clickMod)
                .padding(horizontal = 12.dp, vertical = 10.dp)
                .semantics(mergeDescendants = true) {
                  contentDescription = listOfNotNull(tile.label, tile.value, tile.subtitle).joinToString("，")
                },
              verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
              Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
              ) {
                if (tile.accent != null) {
                  Canvas(Modifier.size(6.dp)) { drawCircle(tile.accent) }
                }
                Text(
                  tile.label,
                  style = MochiTheme.textStyles.footnote,
                  color = scheme.onSurfaceVariant,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis,
                  modifier = Modifier.weight(1f, fill = false)
                )
              }
              Text(
                tile.value,
                style = MochiTheme.textStyles.titleMedium.copy(
                  fontWeight = FontWeight.SemiBold,
                  fontFeatureSettings = "tnum"
                ),
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
              if (!tile.subtitle.isNullOrBlank()) {
                Text(
                  tile.subtitle,
                  style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
                  color = scheme.onSurfaceVariant,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis
                )
              }
            }
          }
          repeat(effectiveCols - row.size) {
            Spacer(Modifier.weight(1f))
          }
        }
      }
      if (footer != null) {
        Box(Modifier.padding(horizontal = 2.dp)) { footer() }
      }
    }
  }
  if (cardWrapped) {
    MochiListCard(modifier = modifier.fillMaxWidth(), content = body)
  } else {
    Box(modifier = modifier.fillMaxWidth()) { body() }
  }
}

private val periodShortLabels = listOf("今日", "昨日", "本周", "本月", "全部", "自定义")

/** Horizontal chip strip for selecting the active period directly on screen. */
@Composable
internal fun MochiPeriodStrip(s: HubUiState, vm: HubViewModel, modifier: Modifier = Modifier) {
  val choices = AnalyticsPeriodKind.entries.filter {
    !it.needsRange || s.authorization?.capabilities?.usageRange == true
  }
  val sheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Large))
  var editing by rememberSaveable { mutableStateOf(false) }

  MochiChipGroup(
    modifier = modifier.fillMaxWidth(),
    contentPadding = PaddingValues(0.dp),
    bleed = 16.dp
  ) {
    choices.forEach { kind ->
      key(kind) {
        MochiChip(
          label = periodShortLabels[kind.ordinal],
          selected = s.analyticsPeriod == kind,
          onClick = {
            if (kind == AnalyticsPeriodKind.Custom) {
              editing = true
              sheet.show()
            } else {
              vm.setAnalyticsPeriod(kind)
            }
          }
        )
      }
    }
  }

  MochiSheet(sheet, MochiSheetPresentation.Adaptive, onDismiss = { editing = false }) {
    if (editing) {
      RangeEditor(s) { from, to, start, end ->
        vm.loadCustomRange(from.toString(), to.toString(), start, end)
        sheet.hide()
      }
    }
  }
}

/** Visual ranking row with icon/dot, bold tabular tokens, percentage, cost subtitle, and share bar. */
@Composable
internal fun MochiShareRow(
  entry: ShareEntry,
  totalTokens: Long,
  maxTokens: Long,
  brandClient: Boolean,
  accentColor: Color,
  modifier: Modifier = Modifier,
  onClick: (() -> Unit)? = null
) {
  val scheme = MochiTheme.colorScheme
  val money = rememberCostFormatter()
  val reduce = mochiReduceMotion()
  val targetRatio = when {
    entry.creditsOnly -> 0f
    maxTokens > 0L -> (entry.tokens.toFloat() / maxTokens.toFloat()).coerceIn(0f, 1f)
    else -> 0f
  }
  val progress by animateFloatAsState(
    targetValue = targetRatio,
    animationSpec = if (reduce) snap() else MochiSprings.smooth(480),
    label = "shareBar"
  )
  val sharePct = if (!entry.creditsOnly && totalTokens > 0L) {
    (entry.tokens * 100.0 / totalTokens).roundToInt()
  } else null
  val iconRes = if (brandClient) ClientIcons.drawable(entry.key) else 0
  val isOther = entry.key == "其他"
  val title = if (isOther || !brandClient) entry.key else ClientBranding.label(entry.key)
  val meta = listOfNotNull(
    if (entry.estimated) "估算" else null,
    entry.credits?.let(::formatCredits),
    entry.costUsd?.let { money.format(it) }
  ).joinToString(" · ")
  val primaryValue = if (entry.creditsOnly) entry.credits?.let(::formatCredits) ?: "—" else formatTokensShort(entry.tokens)
  val clickMod = if (onClick != null) {
    Modifier.clickable(
      interactionSource = null,
      indication = mochiPressIndication(),
      role = Role.Button,
      onClick = onClick
    )
  } else Modifier

  Column(
    modifier = modifier
      .fillMaxWidth()
      .then(clickMod)
      .padding(horizontal = 16.dp, vertical = 11.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp)
  ) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      if (iconRes != 0) {
        Image(
          painter = painterResource(iconRes),
          contentDescription = null,
          modifier = Modifier.size(22.dp),
          colorFilter = if (ClientIcons.isMulticolor(entry.key)) null else ColorFilter.tint(scheme.onSurface)
        )
      } else {
        Canvas(Modifier.size(10.dp)) { drawCircle(accentColor) }
      }
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(
          title,
          style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.Medium),
          color = scheme.onSurface,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        if (meta.isNotEmpty()) {
          Text(
            meta,
            style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
            color = scheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
      }
      Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(
          primaryValue,
          style = MochiTheme.textStyles.subhead.copy(
            fontWeight = FontWeight.SemiBold,
            fontFeatureSettings = "tnum"
          ),
          color = scheme.onSurface,
          maxLines = 1
        )
        if (sharePct != null) {
          Text(
            "$sharePct%",
            style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
            color = scheme.onSurfaceVariant,
            maxLines = 1
          )
        }
      }
      if (onClick != null) {
        MochiLucideIcon("chevron-right", size = 14.dp, tint = scheme.onSurface.copy(alpha = 0.35f))
      }
    }
    if (!entry.creditsOnly && maxTokens > 0L) {
      MochiProgressBar(
        progress = progress,
        modifier = Modifier.fillMaxWidth().padding(start = if (iconRes != 0) 32.dp else 20.dp),
        color = accentColor,
        height = 5.dp
      )
    }
  }
}

/** Compact quota row without duplicate percentages, empty gaps, or squeezed labels. */
@Composable
internal fun MochiQuotaCardRow(
  provider: LimitProviderDto,
  peers: List<LimitProviderDto>,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  expanded: Boolean? = null,
  detailContent: (@Composable () -> Unit)? = null
) {
  val scheme = MochiTheme.colorScheme
  val reduce = mochiReduceMotion()
  val (statusLabel, statusTint, statusBg) = quotaStatusMeta(provider, scheme)
  val window = limitingWindow(provider)
  val usedPct = window?.let(::windowUsedPercent)
  val remainingPct = usedPct?.let { (100.0 - it).coerceIn(0.0, 100.0) }
  val meterColor = remainingPct?.let { mochiSeverityColor(it, scheme) } ?: statusTint
  val animatedProgress by animateFloatAsState(
    targetValue = remainingPct?.let { (it / 100.0).toFloat().coerceIn(0f, 1f) } ?: 0f,
    animationSpec = if (reduce) snap() else MochiSprings.smooth(420),
    label = "quotaProgress"
  )
  val windowLabel = window?.let { it.label ?: windowKindLabel(it.kind) }?.takeIf { it.isNotBlank() }
  val rawReset = window?.resetDescription ?: window?.resetsAt?.let { "${formatIsoCompact(it)} 重置" }
    ?: (provider.updatedAt ?: provider.reporting?.receivedAt)?.let { "更新 ${formatIsoCompact(it)}" }
  val compactReset = compactQuotaResetLabel(rawReset)
  val footnote = listOfNotNull(
    windowLabel,
    compactReset
  ).joinToString(" · ").takeIf { it.isNotBlank() }

  Column(
    modifier = modifier
      .fillMaxWidth()
      .clickable(
        interactionSource = null,
        indication = mochiPressIndication(),
        role = Role.Button,
        onClick = onClick
      )
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp)
  ) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(
          limitAccountDisplayName(provider, peers),
          style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.SemiBold),
          color = scheme.onSurface,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
          MochiStatusPill(statusLabel, statusTint, statusBg)
          Text(
            providerDisplayName(provider.provider),
            style = MochiTheme.textStyles.footnote,
            color = scheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
      }
      if (remainingPct != null) {
        Text(
          "${remainingPct.roundToInt()}%",
          style = MochiTheme.textStyles.titleMedium.copy(
            fontWeight = FontWeight.Bold,
            fontFeatureSettings = "tnum"
          ),
          color = meterColor,
          maxLines = 1
        )
      }
      MochiLucideIcon(
        name = when (expanded) {
          true -> "chevron-down"
          else -> "chevron-right"
        },
        size = 15.dp,
        tint = scheme.onSurface.copy(alpha = 0.35f)
      )
    }
    if (remainingPct != null) {
      MochiProgressBar(
        progress = animatedProgress,
        modifier = Modifier.fillMaxWidth(),
        color = meterColor,
        height = 6.dp
      )
    }
    if (footnote != null) {
      Text(
        footnote,
        style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
        color = scheme.onSurfaceVariant,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
    }
    if (detailContent != null) {
      MochiBlurVisibility(visible = expanded == true) {
        Column(Modifier.fillMaxWidth().padding(top = 6.dp)) {
          MochiHorizontalDivider(Modifier.padding(bottom = 8.dp))
          detailContent()
        }
      }
    }
  }
}

internal fun platformLucideIcon(device: DeviceDto): String {
  val raw = listOfNotNull(device.osName, device.platform).joinToString(" ").lowercase()
  return when {
    raw.contains("linux") || raw.contains("ubuntu") || raw.contains("debian") || raw.contains("arch") -> "terminal"
    raw.contains("win") -> "monitor"
    raw.contains("android") || raw.contains("ios") -> "smartphone"
    else -> "laptop"
  }
}

/** Device row with OS icon tile, online status indicator, concise metadata, and tabular usage. */
@Composable
internal fun MochiDeviceRow(
  device: DeviceDto,
  modifier: Modifier = Modifier,
  selected: Boolean = false,
  onClick: (() -> Unit)? = null
) {
  val scheme = MochiTheme.colorScheme
  val money = rememberCostFormatter()
  val id = device.deviceId?.takeIf { it.isNotBlank() }
  val online = deviceCountsAsOnline(device.stale, device.clientStatus)
  val dotColor = if (online) MochiSemantic.positive(scheme.isDark) else scheme.onSurfaceVariant.copy(alpha = 0.55f)
  val iconBg = if (online) scheme.primary.copy(alpha = if (scheme.isDark) 0.22f else 0.14f) else MochiDefaults.fill()
  val iconFg = if (online) scheme.primary else scheme.onSurfaceVariant
  val secondary = listOfNotNull(
    deviceConnectionLabel(device.stale, device.clientStatus),
    formatRelativeTime(device.receivedAt ?: device.updatedAt)
  ).joinToString(" · ")
  val clickMod = if (onClick != null) {
    Modifier.clickable(
      interactionSource = null,
      indication = mochiPressIndication(),
      role = Role.Button,
      onClick = onClick
    )
  } else Modifier

  Row(
    modifier = modifier
      .fillMaxWidth()
      .background(if (selected) scheme.primary.copy(alpha = 0.08f) else Color.Transparent)
      .then(clickMod)
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    Box(Modifier.size(36.dp)) {
      MochiTileIcon(
        icon = platformLucideIcon(device),
        containerColor = iconBg,
        contentColor = iconFg,
        size = 34.dp
      )
      Box(
        modifier = Modifier
          .align(Alignment.BottomEnd)
          .size(11.dp)
          .clip(CircleShape)
          .background(MochiListDefaults.colors().container)
          .padding(1.5.dp)
          .clip(CircleShape)
          .background(dotColor)
      )
    }
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Text(
        device.hostname ?: id ?: "未知设备",
        style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.Medium),
        color = scheme.onSurface,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
      Text(
        secondary,
        style = MochiTheme.textStyles.footnote,
        color = scheme.onSurfaceVariant,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
      )
    }
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Text(
        formatTokensShort(device.periods.today.totalTokens),
        style = MochiTheme.textStyles.subhead.copy(
          fontWeight = FontWeight.SemiBold,
          fontFeatureSettings = "tnum"
        ),
        color = scheme.onSurface,
        maxLines = 1
      )
      Text(
        money.format(device.periods.today.costUsd),
        style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
        color = scheme.onSurfaceVariant,
        maxLines = 1
      )
    }
    if (onClick != null) {
      MochiLucideIcon("chevron-right", size = 14.dp, tint = scheme.onSurface.copy(alpha = 0.35f))
    }
  }
}

/** Multi-segment Token breakdown bar (input / output / cache read / cache write) + 2×2 legend. */
@Composable
internal fun MochiTokenMixBar(
  input: Long?,
  output: Long?,
  cacheRead: Long?,
  cacheWrite: Long?,
  modifier: Modifier = Modifier,
  title: String = "Token 构成"
) {
  val scheme = MochiTheme.colorScheme
  val dark = scheme.isDark
  val segments = listOf(
    Triple("输入", input ?: 0L, scheme.primary),
    Triple("输出", output ?: 0L, MochiSemantic.info(dark)),
    Triple("缓存读取", cacheRead ?: 0L, MochiSemantic.positive(dark)),
    Triple("缓存写入", cacheWrite ?: 0L, MochiSemantic.orange(dark))
  )
  val rawValues = listOf(input, output, cacheRead, cacheWrite)
  val total = segments.sumOf { it.second }.coerceAtLeast(0L)

  MochiListCard(modifier = modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      MochiSectionCardHeader(title, subtitle = if (total > 0L) "合计 ${formatTokensShort(total)}" else "暂无分项数据")
      if (total > 0L) {
        Row(
          modifier = Modifier
            .fillMaxWidth()
            .height(10.dp)
            .clip(MochiCapsule)
            .background(MochiDefaults.fill()),
          horizontalArrangement = Arrangement.spacedBy(2.dp)
        ) {
          segments.forEach { (_, amount, color) ->
            if (amount > 0L) {
              Box(
                Modifier
                  .fillMaxHeight()
                  .weight(amount.toFloat().coerceAtLeast(total * 0.015f))
                  .background(color)
              )
            }
          }
        }
      }
      val labels = listOf("输入", "输出", "缓存读取", "缓存写入")
      labels.indices.chunked(2).forEach { pair ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
          pair.forEach { idx ->
            val color = segments[idx].third
            val raw = rawValues[idx]
            val pct = if (total > 0L && raw != null && raw > 0L) " (${(raw * 100.0 / total).roundToInt()}%)" else ""
            Row(
              Modifier.weight(1f),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
              Canvas(Modifier.size(8.dp)) { drawCircle(color) }
              Column(Modifier.weight(1f)) {
                Text(
                  labels[idx] + pct,
                  style = MochiTheme.textStyles.footnote,
                  color = scheme.onSurfaceVariant,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis
                )
                Text(
                  raw?.let { formatTokens(it) } ?: "—",
                  style = MochiTheme.textStyles.subhead.copy(
                    fontWeight = FontWeight.Medium,
                    fontFeatureSettings = "tnum"
                  ),
                  color = scheme.onSurface,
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
}

/** Interactive MochiSectorChart card with center counter readout and color legend. */
@Composable
internal fun MochiSectorShareCard(
  title: String,
  entries: List<ShareEntry>,
  totalTokens: Long,
  totalCost: Double?,
  brandClients: Boolean,
  modifier: Modifier = Modifier,
  onSelectEntry: ((ShareEntry) -> Unit)? = null
) {
  if (entries.isEmpty()) return
  val scheme = MochiTheme.colorScheme
  val money = rememberCostFormatter()
  val palette = mochiSeriesPalette(scheme)
  val chartEntries = remember(entries) {
    val top = entries.filter { !it.creditsOnly && it.tokens > 0L }
    if (top.size <= 6) top
    else {
      val head = top.take(5)
      val rest = top.drop(5)
      head + ShareEntry(
        key = "其他",
        tokens = rest.sumOf { it.tokens },
        costUsd = rest.mapNotNull { it.costUsd }.takeIf { it.size == rest.size }?.sum(),
        estimated = rest.any { it.estimated }
      )
    }
  }
  if (chartEntries.isEmpty()) return
  val points = remember(chartEntries, palette) {
    chartEntries.mapIndexed { idx, entry ->
      val label = if (entry.key == "其他" || !brandClients) entry.key else ClientBranding.label(entry.key)
      MochiChartPoint(label = label, value = entry.tokens.toFloat(), color = palette[idx.mod(palette.size)])
    }.toImmutableList()
  }
  var selected by remember { mutableStateOf<Int?>(null) }
  val activeEntry = selected?.let { chartEntries.getOrNull(it) }

  MochiListCard(modifier = modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      MochiSectionCardHeader(
        title = title,
        subtitle = buildString {
          append(formatTokensShort(totalTokens))
          if (totalCost != null) {
            append(" · ")
            append(money.format(totalCost))
          }
        }
      )
      Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        MochiSectorChart(
          points = points,
          modifier = Modifier.size(196.dp),
          valueFormatter = { formatTokensShort(it.toLong()) },
          colors = mochiChartColors(scheme),
          behavior = MochiChartDefaults.behavior(
            keepSelection = true,
            hapticProfile = LocalFeedback.current
          ),
          onSelectionChange = { selected = it }
        ) { idx ->
          val focus = idx?.let { chartEntries.getOrNull(it) }
          val focusLabel = when {
            focus == null -> "合计"
            focus.key == "其他" || !brandClients -> focus.key
            else -> ClientBranding.label(focus.key)
          }
          val focusValue = focus?.tokens ?: totalTokens
          Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 12.dp)
          ) {
            Text(
              focusLabel,
              style = MochiTheme.textStyles.footnote.copy(textAlign = TextAlign.Center),
              color = scheme.onSurfaceVariant,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
            MochiCounterText(
              value = focusValue,
              style = MochiTheme.textStyles.titleMedium.copy(
                fontWeight = FontWeight.Bold,
                fontFeatureSettings = "tnum"
              ),
              format = { formatTokensShort(it) }
            )
          }
        }
      }
      // Compact legend adapting to single column when font scale is large or labels are long
      val chartTotal = chartEntries.sumOf { it.tokens }.coerceAtLeast(1L)
      val fontScale = LocalDensity.current.fontScale
      val singleCol = fontScale >= 1.25f || chartEntries.any {
        val lbl = if (it.key == "其他" || !brandClients) it.key else ClientBranding.label(it.key)
        lbl.length > 14
      }
      val cols = if (singleCol) 1 else 2
      chartEntries.chunked(cols).forEachIndexed { rowIdx, pair ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          pair.forEachIndexed { colIdx, entry ->
            val idx = rowIdx * cols + colIdx
            val color = palette[idx.mod(palette.size)]
            val label = if (entry.key == "其他" || !brandClients) entry.key else ClientBranding.label(entry.key)
            val pct = (entry.tokens * 100.0 / chartTotal).roundToInt()
            val isActive = activeEntry == entry
            val clickable = onSelectEntry != null && entry.key != "其他"
            Row(
              modifier = Modifier
                .weight(1f)
                .clip(MochiRoundedRectangle(8.dp))
                .background(if (isActive) color.copy(alpha = 0.14f) else Color.Transparent)
                .then(
                  if (clickable) Modifier.clickable(
                    interactionSource = null,
                    indication = mochiPressIndication(),
                    role = Role.Button,
                    onClick = { onSelectEntry(entry) }
                  ) else Modifier
                )
                .padding(horizontal = 4.dp, vertical = 4.dp),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
              Canvas(Modifier.size(8.dp)) { drawCircle(color) }
              Text(
                label,
                style = MochiTheme.textStyles.footnote,
                color = if (isActive) scheme.onSurface else scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
              )
              Text(
                "$pct%",
                style = MochiTheme.textStyles.footnote.copy(
                  fontWeight = FontWeight.SemiBold,
                  fontFeatureSettings = "tnum"
                ),
                color = scheme.onSurface
              )
            }
          }
          if (pair.size < cols) Spacer(Modifier.weight(1f))
        }
      }
    }
  }
}

/** Floating bottom dock for multi-model comparison so users never have to scroll back to top. */
@Composable
internal fun MochiCompareDock(
  visible: Boolean,
  selectedCount: Int,
  matchedCount: Int,
  onClear: () -> Unit,
  onCompare: () -> Unit,
  modifier: Modifier = Modifier
) {
  val scheme = MochiTheme.colorScheme
  MochiBlurVisibility(visible = visible, modifier = modifier) {
    MochiListCard(
      modifier = Modifier
        .fillMaxWidth()
        .padding(horizontal = 16.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
      ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
          Text(
            "已选 $selectedCount / 4",
            style = MochiTheme.textStyles.subhead.copy(
              fontWeight = FontWeight.SemiBold,
              fontFeatureSettings = "tnum"
            ),
            color = scheme.onSurface
          )
          Text(
            if (matchedCount < 2) "请再选择至少 ${2 - matchedCount} 个当前模型" else "可开始横向对比",
            style = MochiTheme.textStyles.footnote,
            color = scheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
        MochiButton(onClick = onClear, style = MochiButtonStyle.Tonal) { Text("清空") }
        MochiButton(onClick = onCompare, enabled = matchedCount >= 2) { Text("比较模型") }
      }
    }
  }
}

/** Compact hero metric placeholder that matches MochiHeroMetricCard height for Zero-CLS. */
@Composable
internal fun MochiHeroSkeleton(modifier: Modifier = Modifier) {
  Column(
    modifier = modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp)
  ) {
    MochiSkeleton(loading = true, shape = MochiRoundedRectangle(12.dp)) {
      Spacer(Modifier.width(180.dp).height(42.dp))
    }
    MochiSkeleton(loading = true, shape = MochiRoundedRectangle(8.dp)) {
      Spacer(Modifier.width(110.dp).height(20.dp))
    }
  }
}

/** Single rounded card skeleton for Zero-CLS detail slots. */
@Composable
internal fun MochiCardSkeleton(height: Dp, modifier: Modifier = Modifier) {
  MochiSkeleton(
    loading = true,
    shape = MochiRoundedRectangle(MochiListDefaults.SectionCorner),
    modifier = modifier.fillMaxWidth()
  ) {
    Spacer(Modifier.fillMaxWidth().height(height))
  }
}

/** Structured skeleton placeholder mirroring the Overview dashboard geometry. */
@Composable
internal fun MochiOverviewSkeleton(modifier: Modifier = Modifier) {
  Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    MochiSkeleton(loading = true, shape = MochiRoundedRectangle(MochiListDefaults.SectionCorner)) {
      Spacer(Modifier.fillMaxWidth().height(132.dp))
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      repeat(3) {
        MochiSkeleton(loading = true, shape = MochiRoundedRectangle(16.dp), modifier = Modifier.weight(1f)) {
          Spacer(Modifier.fillMaxWidth().height(72.dp))
        }
      }
    }
    MochiSkeleton(loading = true, shape = MochiRoundedRectangle(MochiListDefaults.SectionCorner)) {
      Spacer(Modifier.fillMaxWidth().height(180.dp))
    }
  }
}

/** Subtle helper tint mixing a color gently toward the surface. */
internal fun Color.softTint(surface: Color, amount: Float = 0.14f): Color = lerp(surface, this, amount)

/** Read-only bar chart card for comparing active devices' today usage. */
@Composable
internal fun MochiDeviceComparisonCard(
  devices: List<DeviceDto>,
  title: String = "设备概览",
  subtitle: String? = null,
  badge: String? = null,
  actionLabel: String? = null,
  onAction: (() -> Unit)? = null,
  limit: Int = 6,
  modifier: Modifier = Modifier
) {
  val scheme = MochiTheme.colorScheme
  val shown = devices.take(limit)
  if (shown.isEmpty()) return
  val points: ImmutableList<MochiChartPoint> = remember(shown, scheme) {
    shown.mapIndexed { idx, d ->
      val label = shortDeviceAxisLabel(d.hostname ?: d.deviceId ?: "设备")
      MochiChartPoint(
        label = label,
        value = d.periods.today.totalTokens.toFloat(),
        color = mochiSeriesColor(idx, scheme)
      )
    }.toImmutableList()
  }
  MochiListCard(modifier = modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      MochiSectionCardHeader(title, subtitle, badge, actionLabel, onAction)
      MochiBarChart(
        points = points,
        modifier = Modifier.fillMaxWidth().height(180.dp),
        valueFormatter = { formatTokensShort(it.toLong()) },
        colors = mochiChartColors(scheme),
        behavior = MochiChartDefaults.behavior(hapticProfile = LocalFeedback.current)
      )
    }
  }
}

/** Brand-tinted rounded badge using the synced client/provider vector mark or monogram fallback. */
@Composable
internal fun MochiProviderBadge(
  providerId: String,
  size: Dp = 38.dp,
  modifier: Modifier = Modifier
) {
  val scheme = MochiTheme.colorScheme
  val iconRes = ClientIcons.drawable(providerId)
  val rawAccent = ClientBranding.color(providerId)
  val fg = ClientBranding.adaptiveForeground(providerId, scheme.isDark, scheme.onSurface)
  val bg = rawAccent.copy(alpha = if (scheme.isDark) 0.22f else 0.13f)
  Box(
    modifier = modifier
      .size(size)
      .clip(MochiRoundedRectangle(11.dp))
      .background(bg),
    contentAlignment = Alignment.Center
  ) {
    if (iconRes != 0) {
      Image(
        painter = painterResource(iconRes),
        contentDescription = null,
        modifier = Modifier.size(size * 0.56f),
        colorFilter = if (ClientIcons.isMulticolor(providerId)) null else ColorFilter.tint(fg)
      )
    } else {
      Text(
        text = ClientBranding.monogram(providerId).take(2),
        style = MochiTheme.textStyles.footnote.copy(
          fontWeight = FontWeight.Bold,
          fontSize = (size.value * 0.34f).sp
        ),
        color = fg,
        maxLines = 1
      )
    }
  }
}

/** Compact rounded tag for lightweight metadata inside high-density cards. */
@Composable
internal fun MochiCompactTag(
  text: String,
  contentColor: Color,
  containerColor: Color,
  modifier: Modifier = Modifier
) {
  Box(
    modifier = modifier
      .clip(MochiRoundedRectangle(7.dp))
      .background(containerColor)
      .padding(horizontal = 7.dp, vertical = 3.dp)
  ) {
    Text(
      text = text,
      style = MochiTheme.textStyles.footnote.copy(
        fontSize = 11.sp,
        fontWeight = FontWeight.Medium,
        fontFeatureSettings = "tnum"
      ),
      color = contentColor,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

/** Structured Zero-CLS skeleton placeholder matching the compact Account card geometry. */
@Composable
internal fun MochiAccountListSkeleton(count: Int = 3, modifier: Modifier = Modifier) {
  Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    repeat(count) {
      MochiListCard(modifier = Modifier.fillMaxWidth()) {
        Column(
          modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
          ) {
            MochiSkeleton(loading = true, shape = MochiRoundedRectangle(11.dp)) {
              Spacer(Modifier.size(38.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
              MochiSkeleton(loading = true, shape = MochiRoundedRectangle(6.dp)) {
                Spacer(Modifier.fillMaxWidth(0.55f).height(16.dp))
              }
              MochiSkeleton(loading = true, shape = MochiRoundedRectangle(5.dp)) {
                Spacer(Modifier.fillMaxWidth(0.75f).height(12.dp))
              }
            }
            MochiSkeleton(loading = true, shape = MochiCapsule) {
              Spacer(Modifier.width(48.dp).height(22.dp))
            }
          }
          MochiSkeleton(loading = true, shape = MochiRoundedRectangle(4.dp)) {
            Spacer(Modifier.fillMaxWidth().height(6.dp))
          }
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MochiSkeleton(loading = true, shape = MochiRoundedRectangle(7.dp)) {
              Spacer(Modifier.width(68.dp).height(20.dp))
            }
            MochiSkeleton(loading = true, shape = MochiRoundedRectangle(7.dp)) {
              Spacer(Modifier.width(96.dp).height(20.dp))
            }
          }
        }
      }
    }
  }
}

/** Inline 8-color swatch picker for Mochi theme seed selection: balanced 1×8 or 2×4 grid. */
@Composable
internal fun MochiThemeSeedStrip(
  selectedSeed: ThemeSeedId,
  onSelect: (ThemeSeedId) -> Unit,
  modifier: Modifier = Modifier
) {
  val reduce = mochiReduceMotion()
  val seeds = ThemeSeedId.entries
  BoxWithConstraints(modifier = modifier.fillMaxWidth()) {
    val rows = if (maxWidth >= 296.dp) listOf(seeds) else seeds.chunked(4)
    Column(
      modifier = Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
      rows.forEach { rowSeeds ->
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceEvenly,
          verticalAlignment = Alignment.CenterVertically
        ) {
          rowSeeds.forEach { seed ->
            val swatch = themeSeedSwatch(seed)
            val active = seed == selectedSeed
            val checkTint = if (swatch.red * 0.299f + swatch.green * 0.587f + swatch.blue * 0.114f > 0.65f) {
              Color.Black
            } else {
              Color.White
            }
            val ringWidth by animateDpAsState(
              targetValue = if (active) 2.5.dp else 0.dp,
              animationSpec = if (reduce) snap() else MochiSprings.smooth(300),
              label = "seedRing"
            )
            val dotSize by animateDpAsState(
              targetValue = if (active) 23.dp else 28.dp,
              animationSpec = if (reduce) snap() else MochiSprings.smooth(300),
              label = "seedDot"
            )
            Box(
              modifier = Modifier
                .weight(1f)
                .height(40.dp)
                .clip(CircleShape)
                .clickable(
                  interactionSource = null,
                  indication = mochiPressIndication(),
                  role = Role.RadioButton,
                  onClickLabel = seed.labelZh,
                  onClick = { if (!active) onSelect(seed) }
                )
                .semantics {
                  selected = active
                  contentDescription = seed.labelZh
                },
              contentAlignment = Alignment.Center
            ) {
              Box(
                modifier = Modifier
                  .size(33.dp)
                  .clip(CircleShape)
                  .then(
                    if (active) Modifier.border(ringWidth, swatch, CircleShape)
                    else Modifier
                  ),
                contentAlignment = Alignment.Center
              ) {
                Box(
                  modifier = Modifier
                    .size(dotSize)
                    .clip(CircleShape)
                    .background(swatch),
                  contentAlignment = Alignment.Center
                ) {
                  if (active) {
                    MochiLucideIcon("check", size = 13.dp, tint = checkTint)
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
