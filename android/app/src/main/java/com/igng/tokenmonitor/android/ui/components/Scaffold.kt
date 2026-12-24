package com.igng.tokenmonitor.android.ui.components

import android.os.Build
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import com.igng.tokenmonitor.android.ui.theme.*

val TouchMin = 48.dp

@Composable
fun PageHeading(
  title: String, modifier: Modifier = Modifier, subtitle: String? = null,
  trailing: @Composable (() -> Unit)? = null
) {
  val pages = LocalComponentStyle.current.presentation.pages
  if (pages != null) return pages.PageHeading(title, modifier, subtitle, trailing)
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val fullBleedTop = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiFullBleedTop.current
  val rowContent: @Composable (Modifier) -> Unit = { rowModifier ->
    Row(
      rowModifier
        .fillMaxWidth()
        .then(if (coui != null && fullBleedTop) Modifier.statusBarsPadding() else Modifier)
        .padding(
          start = if (coui != null) 24.dp else 20.dp,
          end = if (coui != null) 16.dp else 20.dp,
          top = if (coui != null) 28.dp else 16.dp,
          bottom = if (coui != null) 10.dp else 16.dp
        ),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(if (coui != null) 4.dp else 0.dp)) {
        if (coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          com.igng.tokenmonitor.android.ui.theme.coui.CouiKitHomeTitle(
            text = title,
            color = coui.labelPrimary
          )
        } else {
          Text(
            title,
            Modifier.semantics { heading() },
            style = if (coui != null) MaterialTheme.typography.headlineLarge else MaterialTheme.typography.headlineLargeEmphasized,
            color = coui?.labelPrimary ?: MaterialTheme.colorScheme.onSurface
          )
        }
        if (!subtitle.isNullOrBlank()) Text(
          subtitle,
          color = coui?.labelSecondary ?: MaterialTheme.colorScheme.onSurfaceVariant,
          style = if (coui != null) MaterialTheme.typography.bodySmall else MaterialTheme.typography.bodyMedium
        )
      }
      trailing?.invoke()
    }
  }
  if (coui != null && trailing != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    com.igng.tokenmonitor.android.ui.theme.coui.CouiKitHeaderBackdropWrapper(
      backgroundColor = coui.pageBackground,
      modifier = modifier.fillMaxWidth()
    ) {
      rowContent(Modifier)
    }
  } else {
    rowContent(modifier)
  }
}

@Composable
fun DetailBar(
  title: String, modifier: Modifier = Modifier, onBack: (() -> Unit)? = null,
  onHome: (() -> Unit)? = null, scrolled: () -> Boolean = { false }, subtitle: String? = null,
  actions: @Composable RowScope.() -> Unit = {}
) = LocalComponentStyle.current.presentation.components.DetailBar(title, modifier, onBack, onHome, scrolled, subtitle, actions)

@Composable
fun rememberScrolledFlag(scrollState: ScrollState): () -> Boolean =
  remember(scrollState) { val past by derivedStateOf { scrollState.value > 0 }; { past } }

@Composable
fun rememberScrolledFlag(listState: androidx.compose.foundation.lazy.LazyListState): () -> Boolean =
  remember(listState) { val past by derivedStateOf { listState.canScrollBackward }; { past } }

enum class ListGroupPosition { Single, First, Middle, Last }
fun listGroupPosition(index: Int, count: Int) = when {
  count <= 1 -> ListGroupPosition.Single
  index == 0 -> ListGroupPosition.First
  index == count - 1 -> ListGroupPosition.Last
  else -> ListGroupPosition.Middle
}

@Composable
fun DataRow(
  primary: String, modifier: Modifier = Modifier, secondary: String? = null, tertiary: String? = null,
  leading: @Composable (() -> Unit)? = null, trailing: @Composable (() -> Unit)? = null,
  trailingPrimary: String? = null, trailingSecondary: String? = null,
  disclosure: Boolean = false, onClick: (() -> Unit)? = null, onLongClick: (() -> Unit)? = null, selected: Boolean = false,
  contentPadding: Dp = Space.l, dividerAbove: Boolean = false, groupPosition: ListGroupPosition? = null
) = LocalComponentStyle.current.presentation.components.DataRow(
  primary, modifier, secondary, tertiary, leading, trailing, trailingPrimary, trailingSecondary,
  disclosure, onClick, onLongClick, selected, contentPadding, dividerAbove, groupPosition
)

@Composable
fun RowGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
  val pages = LocalComponentStyle.current.presentation.pages
  if (pages != null) return pages.RowGroup(modifier, content)
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  if (coui != null) {
    val shape: androidx.compose.ui.graphics.Shape = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      com.igng.tokenmonitor.android.ui.theme.coui.couiKitCardShape()
    } else {
      com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.Card
    }
    Column(
      modifier
        .fillMaxWidth()
        .clip(shape)
        .background(coui.cardBackground, shape),
      content = content
    )
  } else {
    Column(modifier.fillMaxWidth().clip(GroupShapes.cardCorner), content = content)
  }
}

@Composable
fun SectionTabs(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier,
  contentPadding: Dp = 0.dp, showTrack: Boolean = false
) = LocalComponentStyle.current.presentation.components.SectionTabs(
  options, selectedIndex, onSelect, modifier, contentPadding, showTrack
)

@Composable
fun SettingsGroup(
  modifier: Modifier = Modifier, title: String? = null, subtitle: String? = null,
  insetParent: Boolean = false,
  content: @Composable ColumnScope.() -> Unit
) {
  val pages = LocalComponentStyle.current.presentation.pages
  if (pages != null) return pages.SettingsGroup(modifier, title, subtitle, insetParent, content)
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  Column(
    modifier
      .fillMaxWidth()
      .then(if (coui != null && title != null) Modifier.padding(top = 4.dp) else Modifier),
    verticalArrangement = Arrangement.spacedBy(if (coui != null) 0.dp else 8.dp)
  ) {
    if (title != null) {
      if (coui != null) {
        Column(
          Modifier
            .fillMaxWidth()
            .padding(horizontal = if (insetParent) 16.dp else 32.dp, vertical = 8.dp)
        ) {
          Text(
            title,
            style = MaterialTheme.typography.bodySmall.copy(
              fontSize = 12.sp,
              fontWeight = androidx.compose.ui.text.font.FontWeight.Medium
            ),
            color = coui.labelSecondary,
            modifier = Modifier.semantics { heading() }
          )
          if (!subtitle.isNullOrBlank()) {
            Spacer(Modifier.height(2.dp))
            Text(
              subtitle,
              style = MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp),
              color = coui.labelTertiary
            )
          }
        }
      } else {
        SectionHeader(title, Modifier.padding(horizontal = 16.dp), subtitle = subtitle)
      }
    }
    content()
  }
}
