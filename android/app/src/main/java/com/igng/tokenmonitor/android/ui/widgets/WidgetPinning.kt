package com.igng.tokenmonitor.android.ui.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import com.igng.tokenmonitor.android.widget.WidgetKind
import com.igng.tokenmonitor.android.widget.WidgetRegistry

internal fun requestPin(context: Context, kind: WidgetKind): String {
  val manager = AppWidgetManager.getInstance(context)
  if (!manager.isRequestPinAppWidgetSupported) {
    return "当前启动器不支持直接添加。请长按桌面 → 小组件 → 计然。"
  }
  val spec = WidgetRegistry.specs.first { it.kind == kind }
  val provider = ComponentName(context, spec.provider)
  val requested = manager.requestPinAppWidget(provider, null, null)
  return if (requested) {
    "已向启动器发送添加请求。"
  } else {
    "启动器没有接受请求。请长按桌面 → 小组件 → 计然。"
  }
}
