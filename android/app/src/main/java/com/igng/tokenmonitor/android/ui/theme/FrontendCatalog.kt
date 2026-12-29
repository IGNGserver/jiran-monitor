package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID
import com.igng.tokenmonitor.android.data.local.MOCHI_STYLE_ID

internal enum class StyleFamily(val title: String) {
  Default("默认"), Manufacturer("手机厂商原生模式"), Classic("经典"), Debug("调试")
}

internal data class Frontend(val id: String, val label: String, val family: StyleFamily) {
  val shortLabel get() = label.substringBefore(" · ")
  val isMochi get() = id == MOCHI_STYLE_ID
}

/** One persisted ID. Device brand, availability and fallback never rewrite a user's choice. */
internal class FrontendCatalog(installed: List<Pair<String, String>>) {
  private val default = Frontend(MOCHI_STYLE_ID, "Mochi", StyleFamily.Default)
  val available = listOf(default) + installed.map { (id, label) ->
    val family = when (id) {
      COUI_STYLE_ID, "miuix" -> StyleFamily.Manufacturer
      MATERIAL_STYLE_ID -> StyleFamily.Classic
      else -> StyleFamily.Debug
    }
    Frontend(id, label, family)
  }.sortedBy { it.family }

  init {
    require(available.all { it.id.isNotBlank() && it.label.isNotBlank() })
    require(available.distinctBy { it.id }.size == available.size)
  }

  fun resolve(requested: String?) = available.firstOrNull { it.id == requested } ?: default
}
