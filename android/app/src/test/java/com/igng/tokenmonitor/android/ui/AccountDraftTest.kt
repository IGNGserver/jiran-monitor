package com.igng.tokenmonitor.android.ui

import org.junit.Assert.*
import org.junit.Test

class AccountDraftTest {
  @Test fun droppingConsumedCredentialsKeepsOnlyNonSensitiveFieldsUntilClose() {
    val draft = AccountDraft().apply {
      provider = "codex"
      name = "test"
      label = "demo"
      values = mapOf("apiKey" to "test-placeholder")
      paste = "callback"
    }
    draft.clear()
    assertTrue(draft.values.isEmpty())
    assertEquals("", draft.paste)
    assertEquals("codex", draft.provider)
    assertEquals("test", draft.name)
    assertEquals("demo", draft.label)
    draft.reset()
    assertNull(draft.provider)
    assertNull(draft.name)
    assertNull(draft.label)
  }
}
