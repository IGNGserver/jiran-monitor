package com.igng.tokenmonitor.android.ui.components

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import androidx.compose.ui.text.input.*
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DetailBar(
  title: String, modifier: Modifier = Modifier, onBack: (() -> Unit)? = null,
  onHome: (() -> Unit)? = null, scrolled: () -> Boolean = { false }, subtitle: String? = null,
  actions: @Composable RowScope.() -> Unit = {}
) {
  val background = if (scrolled()) MaterialTheme.colorScheme.surfaceContainer else MaterialTheme.colorScheme.surface
  TopAppBar(
    title = {
      Column {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLargeEmphasized,
          maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        if (!subtitle.isNullOrBlank()) Text(subtitle, style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
    },
    modifier = modifier, windowInsets = WindowInsets(0),
    colors = TopAppBarDefaults.topAppBarColors(containerColor = background),
    navigationIcon = { if (onBack != null) IconAction(Symbols.Back, stringResource(R.string.back), onBack) },
    actions = {
      actions()
      if (onHome != null) IconAction(Symbols.Home, stringResource(R.string.back_overview), onHome)
    }
  )
}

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
) {
  val scheme = MaterialTheme.colorScheme
  val shape = when (groupPosition) {
    ListGroupPosition.First -> androidx.compose.foundation.shape.RoundedCornerShape(24.dp,24.dp,6.dp,6.dp)
    ListGroupPosition.Last -> androidx.compose.foundation.shape.RoundedCornerShape(6.dp,6.dp,24.dp,24.dp)
    ListGroupPosition.Single -> GroupShapes.cardCorner
    else -> GroupShapes.smallCorner
  }
  val surface = modifier.fillMaxWidth().padding(top = if (dividerAbove) 3.dp else 0.dp)
    .clip(shape).background(if (selected) scheme.secondaryContainer else scheme.surfaceContainerLow)
    .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)
  val interaction = remember { MutableInteractionSource() }
  val interactive = if (onLongClick != null && onClick != null) {
    surface.combinedClickable(onClick = onClick, onLongClick = onLongClick, onLongClickLabel = "加入对比")
  } else surface.actionable(interaction, onClick, focusShape = shape)
  BoxWithConstraints(interactive
    .heightIn(min = 60.dp).padding(horizontal = contentPadding, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
    val stack = LocalDensity.current.fontScale >= 1.3f || maxWidth < 265.dp
    val figures: @Composable () -> Unit = {
      if (trailingPrimary != null || trailingSecondary != null) {
        Column(horizontalAlignment = if (stack) Alignment.Start else Alignment.End) {
          if (trailingPrimary != null) Text(trailingPrimary, style = MaterialTheme.typography.titleMediumEmphasized.copy(fontFeatureSettings = "tnum"))
          if (trailingSecondary != null) Text(trailingSecondary, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
      }
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      leading?.invoke()
      Column(Modifier.weight(1f)) {
        Text(primary, style = MaterialTheme.typography.titleMedium)
        if (!secondary.isNullOrBlank()) Text(secondary, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
        if (!tertiary.isNullOrBlank()) Text(tertiary, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        if (stack) {
          figures()
          trailing?.invoke()
        }
      }
      if (!stack) Box(Modifier.widthIn(max = this@BoxWithConstraints.maxWidth * .42f)) { figures() }
      if (!stack) trailing?.invoke()
      if (disclosure) DisclosureChevron()
    }
  }
}

@Composable
fun RowGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
  Column(modifier.fillMaxWidth().clip(GroupShapes.cardCorner), content = content)
}

@Composable
fun SectionTabs(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier,
  contentPadding: Dp = 0.dp, showTrack: Boolean = false
) {
  val inset = modifier.padding(horizontal = contentPadding)
  if (!showTrack) {
    OptionGroup(options, selectedIndex, onSelect, inset)
    return
  }
  BoxWithConstraints(inset.fillMaxWidth()) {
    val font = LocalDensity.current.fontScale
    val unit = maxWidth / options.size
    val scroll = options.any { maxOf(48f, it.length * 14f * font + 18f).dp > unit }
    val tabs: @Composable () -> Unit = {
      options.forEachIndexed { index, text ->
        Tab(index == selectedIndex, { onSelect(index) }) {
          Text(text, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(vertical = 14.dp))
        }
      }
    }
    if (scroll) PrimaryScrollableTabRow(selectedTabIndex = selectedIndex, edgePadding = 0.dp, tabs = tabs)
    else PrimaryTabRow(selectedTabIndex = selectedIndex, tabs = tabs)
  }
}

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
