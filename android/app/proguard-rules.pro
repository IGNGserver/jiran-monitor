# Keep generic signatures, annotations, and metadata needed by Retrofit and kotlinx.serialization.
-keepattributes Signature, InnerClasses, EnclosingMethod, RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations

# Retrofit interfaces and annotated service methods.
-keepclassmembers,allowshrinking,allowobfuscation interface * {
  @retrofit2.http.* <methods>;
}
-keep,allowobfuscation,allowshrinking interface com.igng.tokenmonitor.android.data.remote.HubApi
-dontwarn retrofit2.**
-dontwarn kotlin.Unit

# kotlinx.serialization generated serializers and DTO companions.
-keepclassmembers class kotlinx.serialization.json.** {
  *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
  kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.igng.tokenmonitor.android.**$$serializer { *; }
-keepclassmembers class com.igng.tokenmonitor.android.** {
  *** Companion;
}
-keepclasseswithmembers class com.igng.tokenmonitor.android.** {
  kotlinx.serialization.KSerializer serializer(...);
}

# OkHttp / Okio optional runtime references.
-dontwarn okio.**
-dontwarn okhttp3.internal.platform.**
-dontwarn org.codehaus.mojo.animal_sniffer.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn org.bouncycastle.**
-dontwarn com.google.errorprone.annotations.**

# App widget providers and action receiver instantiated by the Android framework.
-keep class com.igng.tokenmonitor.android.widget.*Provider { public <init>(); }
-keep class com.igng.tokenmonitor.android.widget.WidgetActionReceiver { public <init>(); }
-keep class com.igng.tokenmonitor.android.widget.WidgetConfigActivity { public <init>(); }

# Room databases (including WorkManager's WorkDatabase_Impl) are instantiated reflectively
# via Class.forName(...).getDeclaredConstructor().newInstance(). WorkManager 2.9.x pulls
# room-runtime 2.5.x whose consumer rules omit `<init>()` under AGP 9 / R8 full mode.
-keep class * extends androidx.room.RoomDatabase {
  <init>();
}
-keep class androidx.work.impl.WorkDatabase_Impl {
  public <init>();
}
-keep class * extends androidx.work.ListenableWorker {
  public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class * extends androidx.work.InputMerger {
  public <init>();
}
-keep class * implements androidx.startup.Initializer {
  public <init>();
}
