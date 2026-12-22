# Keep ServiceLoader provider for the MIUIX component style adapter.
-keep class com.igng.tokenmonitor.android.ui.theme.miuix.MiuixComponents { *; }
-keep class * implements com.igng.tokenmonitor.android.ui.theme.miuix.MiuixComponents {
  public <init>();
}
