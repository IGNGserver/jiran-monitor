package com.igng.tokenmonitor.android.ui

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.AccountAlert
import com.igng.tokenmonitor.android.widget.WidgetIntents

internal object AccountNotifications {
  private const val CHANNEL = "account_mismatches"
  fun needsPermission(context: Context) = Build.VERSION.SDK_INT >= 33 &&
    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

  // Persist only opaque alert IDs. The account route is used exclusively for navigation.
  @Synchronized
  fun publish(context: Context, alerts: List<AccountAlert>) {
    if (alerts.isEmpty() || needsPermission(context)) return
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    manager.createNotificationChannel(NotificationChannel(
      CHANNEL, context.getString(R.string.probe_notify_title), NotificationManager.IMPORTANCE_DEFAULT
    ))
    val prefs = context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)
    val seen = prefs.getString("seen", "").orEmpty().split(',').filter { it.isNotEmpty() }.toMutableSet()
    for (alert in alerts) {
      if (!seen.add(alert.alertId)) continue
      val intent = Intent(context, MainActivity::class.java)
        .setAction("account." + alert.alertId)
        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        .putExtra(WidgetIntents.EXTRA_DESTINATION, "account/" + alert.accountId)
      val tap = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val notification = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification_warning)
        .setContentTitle(context.getString(R.string.probe_notify_title))
        .setContentText(context.getString(R.string.probe_warning))
        .setContentIntent(tap)
        .setAutoCancel(true)
        .build()
      try {
        manager.notify(alert.alertId, 1, notification)
      } catch (_: SecurityException) {
        seen.remove(alert.alertId)
      }
    }
    prefs.edit().putString("seen", seen.toList().takeLast(512).joinToString(",")).apply()
  }
}
