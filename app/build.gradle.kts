plugins { id("com.android.application") }
android {
    namespace = "com.hi5tz.radio"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.hi5tz.radio"
        minSdk = 23
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"
    }
}
dependencies {
    implementation("androidx.media3:media3-exoplayer:1.6.1")
    implementation("androidx.media3:media3-session:1.6.1")
    implementation("com.google.guava:guava:33.3.1-android")
}
