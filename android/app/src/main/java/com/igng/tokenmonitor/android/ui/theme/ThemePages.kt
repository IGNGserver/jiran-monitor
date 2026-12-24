package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.igng.tokenmonitor.android.data.model.PeriodDto
import java.time.LocalDate

/** Optional page chrome. The workspace owns navigation, selection and the fleet calendar. */
internal interface ThemePages {
  @Composable
  fun Scaffold(snackbarHost: @Composable () -> Unit, content: @Composable () -> Unit)

  @Composable
  fun FloatingToolbar(content: @Composable RowScope.() -> Unit)

  @Composable
  fun RefreshIndicator(refreshing: Boolean, distanceFraction: () -> Float, modifier: Modifier)

  @Composable
  fun PageHeading(title: String, modifier: Modifier, subtitle: String?, trailing: @Composable (() -> Unit)?)

  @Composable
  fun RowGroup(modifier: Modifier, content: @Composable ColumnScope.() -> Unit)

  @Composable
  fun SettingsGroup(
    modifier: Modifier, title: String?, subtitle: String?, insetParent: Boolean,
    content: @Composable ColumnScope.() -> Unit
  )

  @Composable
  fun MetricHeroCard(
    title: String, period: PeriodDto?, modifier: Modifier, subtitle: String?,
    trailing: @Composable (() -> Unit)?, precise: Boolean, onToggle: (() -> Unit)?
  )

  @Composable
  fun CompactMetricCard(title: String, period: PeriodDto?, modifier: Modifier)

  @Composable
  fun ManagementIcon(icon: Int)

  @Composable
  fun PeriodMenu(
    choices: List<String>, selected: Int, open: Boolean,
    onOpenChange: (Boolean) -> Unit, onSelect: (Int) -> Unit
  )

  @Composable
  fun DateRange(
    today: LocalDate, zoneLabel: String, initialStartDate: LocalDate, initialEndDate: LocalDate,
    initialStartHour: Int, initialEndHour: Int, onDismiss: () -> Unit,
    onConfirm: (LocalDate, LocalDate, Int, Int) -> Unit
  )
}
