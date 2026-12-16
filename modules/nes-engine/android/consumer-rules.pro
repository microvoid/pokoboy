# Keep Expo native module, JNI bridge, and custom player views intact in R8/ProGuard Release builds
-keep class expo.modules.nesengine.** { *; }
-keepclassmembers class expo.modules.nesengine.** {
    native <methods>;
}
