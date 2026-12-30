package com.igng.tokenmonitor.android.widget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.igng.tokenmonitor.android.MainActivity

/**
 * Every PendingIntent here is immutable and explicit. The widget's click target
 * is a route name, never a URL or a secret; the receiver that can spend the
 * owner key's network is not exported.
 */
object WidgetIntents {
  const val EXTRA_DESTINATION = "com.igng.tokenmonitor.android.extra.DESTINATION"
  const val EXTRA_WIDGET_ID = "com.igng.tokenmonitor.android.extra.WIDGET_ID"

  const val ACTION_REFRESH = "com.igng.tokenmonitor.android.widget.action.REFRESH"
  const val ACTION_TOKENS = "com.igng.tokenmonitor.android.widget.action.SHOW_TOKENS"
  const val ACTION_COST = "com.igng.tokenmonitor.android.widget.action.SHOW_COST"

  fun metricFor(action: String?, hideCost: Boolean): WidgetTrendMetric? = when {
    hideCost -> null // A stale PendingIntent must not overwrite the saved preference.
    action == ACTION_TOKENS -> WidgetTrendMetric.Tokens
    action == ACTION_COST -> WidgetTrendMetric.Cost
    else -> null
  }

  fun routeFor(kind: WidgetKind): String = when (kind) {
    WidgetKind.Today, WidgetKind.Dashboard -> "overview"
    WidgetKind.Quota -> "status"
    WidgetKind.Trend -> "analytics/trends"
    WidgetKind.Models -> "analytics/models"
  }

  fun open(context: Context, kind: WidgetKind, widgetId: Int): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).apply {
      putExtra(EXTRA_DESTINATION, routeFor(kind))
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_CLEAR_TOP or
        Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    return PendingIntent.getActivity(
      context,
      widgetId,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  fun refresh(context: Context, widgetId: Int): PendingIntent =
    action(context, widgetId, ACTION_REFRESH)

  fun selectTrend(context: Context, widgetId: Int, metric: WidgetTrendMetric): PendingIntent =
    action(context, widgetId, if (metric == WidgetTrendMetric.Tokens) ACTION_TOKENS else ACTION_COST)

  private fun action(context: Context, widgetId: Int, action: String): PendingIntent {
    val intent = Intent(context, WidgetActionReceiver::class.java).apply {
      this.action = action
      putExtra(EXTRA_WIDGET_ID, widgetId)
    }
    return PendingIntent.getBroadcast(
      context,
      widgetId,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }
}
