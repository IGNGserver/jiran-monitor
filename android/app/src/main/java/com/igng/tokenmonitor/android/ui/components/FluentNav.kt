package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.ui.components.FluentIcons
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.annotation.DrawableRes
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.theme.FluentMotion
import com.igng.tokenmonitor.android.ui.theme.FluentShapeDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentSpacingDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentTypeRamp
import com.igng.tokenmonitor.android.ui.theme.LocalFluentAdaptation
import com.igng.tokenmonitor.android.ui.theme.LocalFluentColors

/**
 * Fluent 2 destination record for the shell.
 *
 * Fluent uses *outlined* glyphs at rest and promotes the selected item to its
 * filled variant.  This app only ships one variant per destination, so the
 * selection signal is carried by colour, weight and the underline instead.
 */
data class FluentDestination(
  val route: String,
  val label: String,
  @DrawableRes val icon: Int
)

object FluentDestinations {
  val all = listOf(
    FluentDestination("overview", "总览", FluentIcons.Home),
    FluentDestination("analytics", "分析", FluentIcons.Poll),
    FluentDestination("devices", "设备", FluentIcons.PhoneLaptop),
    FluentDestination("more", "更多", FluentIcons.Apps)
  )
  val routes: Set<String> = all.map { it.route }.toSet()
}

/**
 * Fluent 2 bottom global-navigation bar.
 *
 * Deliberate departures from Material 3's `NavigationBar`:
 *   • no pill "active indicator" behind the icon — Fluent marks selection with a
 *     2px underline plus brand foreground, keeping the icon grid undisturbed;
 *   • no tonal container: the bar is the same surface as the page, separated
 *     only by a hairline, because Fluent layers by stroke at the app-chrome edge;
 *   • labels always visible (Fluent does not collapse labels for unselected
 *     destinations, since a collapsed label costs recognition).
 */
@Composable
fun FluentNavBar(
  destinations: List<FluentDestination>,
  currentRoute: String?,
  onSelect: (FluentDestination) -> Unit,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  Column(
    modifier
      .fillMaxWidth()
      .background(colors.neutralBackground1)
      .navigationBarsPadding()
  ) {
    Box(
      Modifier
        .fillMaxWidth()
        .height(0.5.dp)
        .background(colors.neutralStroke2)
    )
    Row(
      Modifier
        .fillMaxWidth()
        // min, not fixed — the label under each glyph has to be able to grow.
        .heightIn(min = if (LocalFluentAdaptation.current.isLargeFont) 72.dp else 56.dp)
        .padding(horizontal = FluentSpacingDefaults.xs),
      horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.xxs)
    ) {
      destinations.forEach { destination ->
        val selected = currentRoute == destination.route
        Box(Modifier.weight(1f)) {
          FluentNavItem(
            destination = destination,
            selected = selected,
            onClick = { onSelect(destination) },
            modifier = Modifier.fillMaxWidth()
          )
        }
      }
    }
  }
}

@Composable
private fun FluentNavItem(
  destination: FluentDestination,
  selected: Boolean,
  onClick: () -> Unit,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  val adaptation = LocalFluentAdaptation.current
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val hovered = rememberFluentHover(interaction)
  val tint by animateColorAsState(
    targetValue = if (selected) colors.brandForeground1 else colors.neutralForeground2,
    animationSpec = tween(FluentMotion.normal, easing = FluentMotion.standard),
    label = "navTint"
  )
  val indicator by animateFloatAsState(
    targetValue = if (selected) 1f else 0f,
    animationSpec = tween(FluentMotion.faster, easing = FluentMotion.standard),
    label = "navIndicator"
  )
  val itemShape = FluentShapeDefaults.controlCorner
  Column(
    modifier
      .heightIn(min = if (adaptation.isLargeFont) 68.dp else 56.dp)
      .clip(itemShape)
      .background(
        when {
          pressed -> colors.subtleBackgroundPressed
          hovered -> colors.subtleBackgroundHover
          else -> Color.Transparent
        }
      )
      .hoverable(interaction)
      .selectable(
        selected = selected,
        role = Role.Tab,
        interactionSource = interaction,
        indication = null,
        onClick = onClick
      )
      .then(Modifier.fluentFocusRing(interaction, itemShape))
      .padding(vertical = FluentSpacingDefaults.xs),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.Center
  ) {
    Box(
      Modifier
        .width(20.dp)
        .height(2.5.dp)
        .graphicsLayer {
          alpha = indicator
          scaleX = 0.4f + 0.6f * indicator
        }
        .clip(RoundedCornerShape(2.dp))
        .background(colors.brandForeground1)
    )
    Spacer(Modifier.height(FluentSpacingDefaults.xs))
    Icon(
      painter = painterResource(destination.icon),
      contentDescription = null,
      modifier = Modifier.size(22.dp),
      tint = tint
    )
    Spacer(Modifier.height(FluentSpacingDefaults.xxs))
    Text(
      destination.label,
      style = FluentTypeRamp.caption1,
      fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
      color = tint,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

/**
 * Fluent 2 navigation rail — the tablet / landscape counterpart of
 * [FluentNavBar].  Same selection grammar (brand foreground + underline), just
 * rotated onto the leading edge where the extra width belongs.
 */
@Composable
fun FluentNavRail(
  destinations: List<FluentDestination>,
  currentRoute: String?,
  onSelect: (FluentDestination) -> Unit,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  val itemShape = FluentShapeDefaults.controlCorner
  Row(modifier.fillMaxHeight()) {
    Column(
      Modifier
        .width(84.dp)
        .fillMaxHeight()
        .background(colors.neutralBackground2)
        .statusBarsPadding()
        .navigationBarsPadding()
        .padding(vertical = FluentSpacingDefaults.l),
      verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.xs),
      horizontalAlignment = Alignment.CenterHorizontally
    ) {
      destinations.forEach { destination ->
        val selected = currentRoute == destination.route
        val interaction = remember { MutableInteractionSource() }
        val pressed by interaction.collectIsPressedAsState()
        val hovered = rememberFluentHover(interaction)
        val tint by animateColorAsState(
          targetValue = if (selected) colors.brandForeground1 else colors.neutralForeground2,
          animationSpec = tween(FluentMotion.normal, easing = FluentMotion.standard),
          label = "railTint"
        )
        val indicator by animateFloatAsState(
          targetValue = if (selected) 1f else 0f,
          animationSpec = tween(FluentMotion.faster, easing = FluentMotion.standard),
          label = "railIndicator"
        )
        Column(
          Modifier
            .width(72.dp)
            .heightIn(min = FluentTouchMin)
            .clip(itemShape)
            .background(
              when {
                pressed -> colors.subtleBackgroundPressed
                hovered -> colors.subtleBackgroundHover
                else -> Color.Transparent
              }
            )
            .hoverable(interaction)
            .selectable(
              selected = selected,
              role = Role.Tab,
              interactionSource = interaction,
              indication = null,
              onClick = { onSelect(destination) }
            )
            .then(Modifier.fluentFocusRing(interaction, itemShape))
            .padding(vertical = FluentSpacingDefaults.s),
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          Box(
            Modifier
              .fillMaxWidth()
              .height(24.dp)
          ) {
            Box(
              Modifier
                .align(Alignment.CenterStart)
                .padding(start = FluentSpacingDefaults.xs)
                .width(2.5.dp)
                .height(20.dp)
                .graphicsLayer {
                  alpha = indicator
                  scaleY = 0.4f + 0.6f * indicator
                }
                .clip(RoundedCornerShape(2.dp))
                .background(colors.brandForeground1)
            )
            Icon(
              painter = painterResource(destination.icon),
              contentDescription = null,
              modifier = Modifier
                .align(Alignment.Center)
                .size(22.dp),
              tint = tint
            )
          }
          Spacer(Modifier.height(FluentSpacingDefaults.xs))
          Text(
            destination.label,
            style = FluentTypeRamp.caption1,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            color = tint,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
      }
    }
    Box(
      Modifier
        .fillMaxHeight()
        .width(0.5.dp)
        .background(colors.neutralStroke2)
    )
  }
}
