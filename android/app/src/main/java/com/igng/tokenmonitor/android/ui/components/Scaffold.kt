package com.igng.tokenmonitor.android.ui.components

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
  Row(modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Column(Modifier.weight(1f)) {
      Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLargeEmphasized)
      if (!subtitle.isNullOrBlank()) Text(subtitle, color = MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.bodyMedium)
    }
    trailing?.invoke()
  }
}

@Composable
fun DetailBar(
  title: String, modifier: Modifier = Modifier, onBack: (() -> Unit)? = null,
  onHome: (() -> Unit)? = null, scrolled: () -> Boolean = { false }, subtitle: String? = null,
  actions: @Composable RowScope.() -> Unit = {}
) = LocalComponentStyle.current.components.DetailBar(title, modifier, onBack, onHome, scrolled, subtitle, actions)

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
) = LocalComponentStyle.current.components.DataRow(
  primary, modifier, secondary, tertiary, leading, trailing, trailingPrimary, trailingSecondary,
  disclosure, onClick, onLongClick, selected, contentPadding, dividerAbove, groupPosition
)

@Composable
fun RowGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
  Column(modifier.fillMaxWidth().clip(GroupShapes.cardCorner), content = content)
}

@Composable
fun SectionTabs(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier,
  contentPadding: Dp = 0.dp, showTrack: Boolean = false
) = LocalComponentStyle.current.components.SectionTabs(
  options, selectedIndex, onSelect, modifier, contentPadding, showTrack
)

@Composable
fun SettingsGroup(
  modifier: Modifier = Modifier, title: String? = null, subtitle: String? = null,
  content: @Composable ColumnScope.() -> Unit
) {
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (title != null) SectionHeader(title, Modifier.padding(horizontal = 16.dp), subtitle = subtitle)
    content()
  }
}
