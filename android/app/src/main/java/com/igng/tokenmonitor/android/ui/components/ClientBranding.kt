package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.LocalDarkTheme
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIconHues
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs

/**
 * Desktop-aligned client labels & brand colors (from electron usageCharts / app.js).
 * Unknown ids fall back to a stable hashed chart color.
 */
object ClientBranding {
  val labels: Map<String, String> = mapOf(
    "claude" to "Claude Code",
    "claude-desktop" to "Claude Desktop",
    "codex" to "Codex",
    "hermes" to "Hermes",
    "gemini" to "Gemini",
    "cursor" to "Cursor",
    "opencode" to "OpenCode",
    "openclaw" to "OpenClaw",
    "antigravity" to "Antigravity",
    "cline" to "Cline",
    "kimi" to "Kimi",
    "qwen" to "Qwen",
    "grok" to "Grok Build",
    "copilot" to "GitHub Copilot",
    "pi" to "Pi",
    "zed" to "Zed",
    "kilocode" to "Kilo Code",
    "micode" to "MiMo Code",
    "zcode" to "ZCode",
    "kiro" to "Kiro",
    "codebuddy" to "CodeBuddy",
    "workbuddy" to "WorkBuddy",
    "proma" to "Proma",
    "deepseek-harness" to "DeepSeek Harness",
    "commandcode" to "Command Code",
    "qodercn" to "Qoder CN",
    "reasonix" to "Reasonix",
    "deepseek" to "DeepSeek",
    "xiaomi" to "Xiaomi",
    "mimo" to "MiMo",
    "minimax" to "Minimax",
    "doubao" to "Doubao",
    "ollama" to "Ollama",
    "moonshot" to "Moonshot",
    "xai" to "xAI",
    "meta" to "Meta",
    "mistral" to "Mistral",
    "zai" to "GLM",
    "zaiteam" to "GLM Team",
    "cohere" to "Cohere",
    "volcengine" to "Volcengine",
    "qoder" to "Qoder",
    "openrouter" to "OpenRouter",
    "sakana" to "Sakana (Fugu)",
    "thirdparty" to "Third-party",

    // Every remaining wired harness. These mirror CLIENT_LABELS /
    // CLIENT_COLORS in src/shared-ui/core/data.js one-for-one; a new tracked id
    // has to be added to both, which tests/shared/clientTracking.test.js asserts.
    "roocode" to "Roo Code",
    "amp" to "Amp",
    "droid" to "Droid",
    "mux" to "Mux",
    "kilo" to "Kilo CLI",
    "crush" to "Crush",
    "goose" to "Goose",
    "codebuff" to "Codebuff",
    "freebuff" to "Freebuff",
    "trae" to "Trae",
    "warp" to "Warp",
    "gjc" to "Gajae-Code",
    "jcode" to "Jcode",
    "junie" to "Junie",
    "opencodereview" to "OpenCodeReview",
    "devin-cli" to "Devin CLI",
    "devin-desktop" to "Devin Desktop",
    "senpi" to "Senpi",
    "augment" to "Augment Code",
    "kimchi" to "Kimchi",
    "prime-agent" to "Prime Agent",
    "cherrystudio" to "Cherry Studio",
    "mcode" to "MiniMax Code",
    "fx" to "Fx",
    "lmstudio" to "LM Studio",
    "unsloth" to "Unsloth",
    "hindsight" to "Hindsight"
  )

  private val colors: Map<String, Color> = mapOf(
    "claude" to Color(0xFFCC7C5E),
    "claude-desktop" to Color(0xFFD4927A),
    "codex" to Color(0xFF49A3B0),
    "hermes" to Color(0xFFD4AF37),
    "gemini" to Color(0xFF4285F4),
    "antigravity" to Color(0xFF4285F4),
    "cline" to Color(0xFF323B43),
    "kimi" to Color(0xFF16191E),
    "grok" to Color(0xFF222222),
    "copilot" to Color(0xFF24292F),
    "deepseek" to Color(0xFF4D6BFE),
    "deepseek-harness" to Color(0xFF4D6BFE),
    "commandcode" to Color(0xFF4D8CFF),
    "qodercn" to Color(0xFF2ADB5C),
    "reasonix" to Color(0xFF4D6BFE),
    "cursor" to Color(0xFF2D2D2D),
    "opencode" to Color(0xFF1A1A1A),
    "openclaw" to Color(0xFFFF4D4D),
    "xai" to Color(0xFF222222),
    "meta" to Color(0xFF1D65C1),
    "mistral" to Color(0xFFFA520F),
    "qwen" to Color(0xFF615CED),
    "pi" to Color(0xFF333333),
    "zed" to Color(0xFF4173E7),
    "kilocode" to Color(0xFFF8F676),
    "micode" to Color(0xFF333333),
    "mimo" to Color(0xFFFF6700),
    "xiaomi" to Color(0xFFFF6700),
    "zcode" to Color(0xFF333333),
    "kiro" to Color(0xFF9046FF),
    "codebuddy" to Color(0xFF6C4DFF),
    "workbuddy" to Color(0xFF0DC8A5),
    "proma" to Color(0xFF333333),
    "moonshot" to Color(0xFF16191E),
    "minimax" to Color(0xFFF23F5D),
    "doubao" to Color(0xFF1E37FC),
    "ollama" to Color(0xFF888888),
    "zai" to Color(0xFF333333),
    "zaiteam" to Color(0xFF333333),
    "cohere" to Color(0xFF39594D),
    "volcengine" to Color(0xFF006EFF),
    "qoder" to Color(0xFF2ADB5C),
    "openrouter" to Color(0xFF6B57FF),
    "default" to Color(0xFF6AB4F0),

    // Every remaining wired harness. These mirror CLIENT_LABELS /
    // CLIENT_COLORS in src/shared-ui/core/data.js one-for-one; a new tracked id
    // has to be added to both, which tests/shared/clientTracking.test.js asserts.
    "roocode" to Color(0xFF7C3AED),
    "amp" to Color(0xFFF34E3F),
    "droid" to Color(0xFF000000),
    "mux" to Color(0xFF5B21B6),
    "kilo" to Color(0xFFF8F676),
    "crush" to Color(0xFF7D5CFF),
    "goose" to Color(0xFF000000),
    "codebuff" to Color(0xFF4D8CFF),
    "freebuff" to Color(0xFF22C55E),
    "trae" to Color(0xFF0EA5E9),
    "warp" to Color(0xFF01A4FF),
    "gjc" to Color(0xFFF59E0B),
    "jcode" to Color(0xFF6366F1),
    "junie" to Color(0xFFFE2857),
    "opencodereview" to Color(0xFF0EA5E9),
    "devin-cli" to Color(0xFF111827),
    "devin-desktop" to Color(0xFF111827),
    "senpi" to Color(0xFF8B5CF6),
    "augment" to Color(0xFFFF5C35),
    "kimchi" to Color(0xFFE11D48),
    "prime-agent" to Color(0xFF0F766E),
    "cherrystudio" to Color(0xFFFF5A5F),
    "mcode" to Color(0xFFF23F5D),
    "fx" to Color(0xFF3B82F6),
    "lmstudio" to Color(0xFF5A67D8),
    "unsloth" to Color(0xFF22D3EE),
    "hindsight" to Color(0xFFA855F7),
    "sakana" to Color(0xFFDC2626),
    "thirdparty" to Color(0xFF6B57FF)
  )

  private val fallbacks = listOf(
    Color(0xFF6AB4F0),
    Color(0xFFCC7C5E),
    Color(0xFFA57DF0),
    Color(0xFF49A3B0),
    Color(0xFFF0D66A),
    Color(0xFFF06A7B)
  )

  fun label(id: String): String {
    val key = id.trim().lowercase()
    if (key == "其他" || key.equals("other", true)) return "其他"
    return labels[key] ?: id
  }

  private fun rawColor(id: String): Color {
    val key = id.trim().lowercase()
    if (key == "其他" || key.equals("other", true)) return colors.getValue("default")
    colors[key]?.let { return it }
    // stable hash
    var hash = 0
    for (ch in key) hash = (hash * 31 + ch.code)
    return fallbacks[abs(hash) % fallbacks.size]
  }

  fun color(id: String): Color = liftDark(rawColor(id))

  /**
   * Bright, luminous ColorOS 17 client brand overrides (Light & Dark) so dull/near-black
   * monochrome client marks read as vivid, airy jewel tones in COUI mode without mutating
   * [colors] (which M3E and desktop-parity tests depend on).
   */
  private val couiLightOverrides: Map<String, Color> = mapOf(
    "codex" to Color(0xFF00C2B8),
    "antigravity" to Color(0xFF1A90FF),
    "gemini" to Color(0xFF26A4FF),
    "deepseek" to Color(0xFF5B6CFF),
    "deepseek-harness" to Color(0xFF5B6CFF),
    "reasonix" to Color(0xFF6355FF),
    "claude" to Color(0xFFFF7A52),
    "claude-desktop" to Color(0xFFFF926B),
    "qoder" to Color(0xFF00C451),
    "qodercn" to Color(0xFF00C878),
    "cursor" to Color(0xFF6355FF),
    "copilot" to Color(0xFF18A0FB),
    "kimi" to Color(0xFF00B4D8),
    "moonshot" to Color(0xFF00B4D8),
    "opencode" to Color(0xFF9B4DFF),
    "cline" to Color(0xFF00C496),
    "grok" to Color(0xFFFF6B4A),
    "xai" to Color(0xFFFF6B4A),
    "proma" to Color(0xFFFF4D8D),
    "zai" to Color(0xFF387BFF),
    "zaiteam" to Color(0xFF4D8CFF),
    "ollama" to Color(0xFF00B8D9),
    "cohere" to Color(0xFF00C28A),
    "meta" to Color(0xFF1E90FF),
    "doubao" to Color(0xFF3E6BFF),
    "qwen" to Color(0xFF7B61FF),
    "default" to Color(0xFF38B6FF)
  )

  private val couiDarkOverrides: Map<String, Color> = mapOf(
    "codex" to Color(0xFF2CE0D4),
    "antigravity" to Color(0xFF47A8FF),
    "gemini" to Color(0xFF54BAFF),
    "deepseek" to Color(0xFF7D8BFF),
    "deepseek-harness" to Color(0xFF7D8BFF),
    "reasonix" to Color(0xFF857AFF),
    "claude" to Color(0xFFFF9575),
    "claude-desktop" to Color(0xFFFFAA8A),
    "qoder" to Color(0xFF30E074),
    "qodercn" to Color(0xFF36E694),
    "cursor" to Color(0xFF857AFF),
    "copilot" to Color(0xFF47B8FF),
    "kimi" to Color(0xFF33CCE8),
    "moonshot" to Color(0xFF33CCE8),
    "opencode" to Color(0xFFB878FF),
    "cline" to Color(0xFF2EE0B2),
    "grok" to Color(0xFFFF886B),
    "xai" to Color(0xFFFF886B),
    "proma" to Color(0xFFFF73A6),
    "zai" to Color(0xFF6199FF),
    "zaiteam" to Color(0xFF75A8FF),
    "ollama" to Color(0xFF36CFE8),
    "cohere" to Color(0xFF2ED9A6),
    "meta" to Color(0xFF4CA8FF),
    "doubao" to Color(0xFF668CFF),
    "qwen" to Color(0xFF9C87FF),
    "default" to Color(0xFF5CC8FF)
  )

  private fun liftColorForCoui(raw: Color, key: String, dark: Boolean, chartPalette: List<Color>): Color {
    val hsv = FloatArray(3)
    android.graphics.Color.colorToHSV(raw.toArgb(), hsv)
    // Near-black or low-chroma charcoal marks become a deterministic jewel hue from the active palette.
    if (hsv[1] < 0.16f || hsv[2] < 0.30f) {
      var hash = 0
      for (ch in key) hash = (hash * 31 + ch.code)
      return chartPalette[abs(hash) % chartPalette.size]
    }
    hsv[1] = if (dark) hsv[1].coerceIn(0.62f, 0.88f) else hsv[1].coerceIn(0.72f, 0.94f)
    hsv[2] = if (dark) hsv[2].coerceIn(0.90f, 1.0f) else hsv[2].coerceIn(0.84f, 0.98f)
    return Color(android.graphics.Color.HSVToColor(hsv))
  }

  /**
   * Style-aware brand color: returns classic [color] in Material 3 Expressive mode and
   * bright ColorOS 17 jewel hues in COUI mode.
   */
  @Composable
  fun colorForCurrentStyle(id: String): Color {
    val coui = LocalCouiColors.current ?: return color(id)
    val key = id.trim().lowercase()
    if (key == "其他" || key.equals("other", true)) {
      return if (coui.isDark) Color(0xFF74C2FF) else Color(0xFF38B6FF)
    }
    val override = if (coui.isDark) couiDarkOverrides[key] else couiLightOverrides[key]
    if (override != null) return override
    return liftColorForCoui(rawColor(id), key, coui.isDark, coui.chartColors)
  }

  /**
   * Brand colour usable as a *foreground* on this client's own quiet tile.
   * Near-black monochrome marks (Kimi, Grok, Copilot, Cursor, Proma, ZCode, Cline, …)
   * use neutral foreground on dark surfaces, saturated dark hues lift toward white,
   * and ultra-bright yellow marks (Kilo) flip to dark ink on light surfaces.
   */
  @Composable
  fun liftDarkTinted(clientId: String): Color {
    val raw = rawColor(clientId)
    val lum = relativeLuminance(raw)
    val chroma = colorChroma(raw)
    val scheme = MaterialTheme.colorScheme
    // The *resolved* theme, not `isSystemInDarkTheme()`: the client lets a user pin dark
    // while the platform stays light, and asking the system here made the lifted colour
    // and the tile alpha disagree with the surface they were painted on.
    return if (LocalDarkTheme.current) {
      when {
        lum < 0.14f && chroma < 0.14f -> scheme.onSurface
        lum < 0.14f -> blend(raw, Color.White, 0.45f)
        else -> raw
      }
    } else {
      if (lum > 0.65f) scheme.onSurface else raw
    }
  }

  internal fun isNeutralDarkBrand(clientId: String): Boolean {
    val raw = rawColor(clientId)
    return relativeLuminance(raw) < 0.14f && colorChroma(raw) < 0.14f
  }

  internal fun isHighLuminanceBrand(clientId: String): Boolean =
    relativeLuminance(rawColor(clientId)) > 0.65f

  private fun linearizeChannel(v: Float): Float =
    if (v <= 0.03928f) v / 12.92f else Math.pow((v + 0.055) / 1.055, 2.4).toFloat()

  private fun relativeLuminance(c: Color): Float =
    0.2126f * linearizeChannel(c.red) +
      0.7152f * linearizeChannel(c.green) +
      0.0722f * linearizeChannel(c.blue)

  private fun colorChroma(c: Color): Float =
    maxOf(c.red, c.green, c.blue) - minOf(c.red, c.green, c.blue)

  private fun blend(a: Color, b: Color, t: Float): Color = Color(
    red = a.red + (b.red - a.red) * t,
    green = a.green + (b.green - a.green) * t,
    blue = a.blue + (b.blue - a.blue) * t,
    alpha = a.alpha
  )

  /** Slightly lighten near-black brand colors so chart bars stay visible on dark surfaces. */
  private fun liftDark(c: Color): Color {
    return if (relativeLuminance(c) < 0.05f) c.copy(red = 0.45f, green = 0.45f, blue = 0.48f) else c
  }

  fun platformIconId(platform: String?): String? {
    val value = platform?.trim()?.lowercase().orEmpty()
    return when {
      value.contains("darwin") || value.contains("mac") -> "os-apple"
      value.contains("win") -> "os-windows"
      value.contains("linux") -> "os-linux"
      else -> null
    }
  }

  fun monogram(id: String): String {
    val label = label(id)
    val parts = label.split(' ', '-', '_').filter { it.isNotBlank() }
    return when {
      parts.size >= 2 -> "${parts[0].first().uppercaseChar()}${parts[1].first().uppercaseChar()}"
      label.length >= 2 -> label.take(2).replaceFirstChar { it.uppercaseChar() }
      label.isNotEmpty() -> label.take(1).uppercase()
      else -> "?"
    }
  }
}

@Composable
fun ClientMonogram(
  clientId: String,
  modifier: Modifier = Modifier,
  size: Dp = 28.dp
) {
  val coui = LocalCouiColors.current
  val bg = ClientBranding.colorForCurrentStyle(clientId)
  val isDark = LocalDarkTheme.current
  val fg = if (0.2126f * bg.red + 0.7152f * bg.green + 0.0722f * bg.blue > 0.55f) {
    Color(0xFF1A1A1A)
  } else {
    Color.White
  }
  val mark = ClientIcons.drawable(clientId)
  if (mark != 0) {
    val colors = MaterialTheme.colorScheme
    val isMulticolor = ClientIcons.isMulticolor(clientId)
    val iconTint = when {
      isMulticolor -> Color.Unspecified
      coui != null -> bg
      else -> ClientBranding.liftDarkTinted(clientId)
    }
    val useNeutralTile = isMulticolor || (coui == null && isDark && ClientBranding.isNeutralDarkBrand(clientId))
    val useWarmLightTile = coui == null && !isMulticolor && !isDark && ClientBranding.isHighLuminanceBrand(clientId)
    // Multicolor marks keep their authored brand palette (`Color.Unspecified`) on a
    // quiet neutral tile so layered colours and gradients are never flattened into a
    // single silhouette. Near-black monochrome brands on dark theme also use the
    // neutral tile with neutralForeground1 for reliable contrast.
    val tileBg = when {
      useNeutralTile -> if (coui != null) coui.container4 else colors.surfaceContainer
      useWarmLightTile -> bg.copy(alpha = 0.45f)
      isDark -> iconTint.copy(alpha = if (coui != null) 0.22f else 0.20f)
      else -> bg.copy(alpha = if (coui != null) 0.13f else 0.12f)
    }
    val tileBorder = when {
      useNeutralTile -> if (coui != null) coui.hairlineDivider else colors.outlineVariant
      useWarmLightTile -> bg.copy(alpha = 0.85f)
      isDark -> iconTint.copy(alpha = if (coui != null) 0.30f else 0.34f)
      else -> bg.copy(alpha = if (coui != null) 0.20f else 0.18f)
    }
    Box(
      modifier = modifier
        .size(size)
        .clip(GroupShapes.controlCorner)
        .background(tileBg)
        .border(0.5.dp, tileBorder, GroupShapes.controlCorner),
      contentAlignment = Alignment.Center
    ) {
      Icon(
        painter = painterResource(mark),
        contentDescription = ClientBranding.label(clientId),
        tint = iconTint,
        modifier = Modifier.size(size * 0.65f)
      )
    }
    return
  }
  Box(
    modifier = modifier
      .size(size)
      .clip(GroupShapes.controlCorner)
      .background(bg),
    contentAlignment = Alignment.Center
  ) {
    Text(
      ClientBranding.monogram(clientId),
      color = fg,
      fontSize = (size.value * 0.36f).sp,
      fontWeight = FontWeight.Bold,
      style = MaterialTheme.typography.labelSmall.copy(fontSize = (size.value * 0.36f).sp)
    )
  }
}

@Composable
fun PlatformOsIcon(
  platform: String?,
  modifier: Modifier = Modifier,
  size: Dp = 16.dp
) {
  val iconId = ClientBranding.platformIconId(platform) ?: return
  val mark = ClientIcons.drawable(iconId)
  if (mark == 0) return
  val coui = LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val isMulticolor = ClientIcons.isMulticolor(iconId)
  val resolvedTint = when {
    isMulticolor -> Color.Unspecified
    coui != null -> when (iconId) {
      "os-apple" -> CouiIconHues.blue(coui.isDark)
      "os-windows" -> CouiIconHues.cyan(coui.isDark)
      "os-linux" -> CouiIconHues.orange(coui.isDark)
      else -> coui.primary
    }
    else -> colors.onSurfaceVariant
  }
  Icon(
    painter = painterResource(mark),
    contentDescription = null,
    tint = resolvedTint,
    modifier = modifier.size(size)
  )
}
