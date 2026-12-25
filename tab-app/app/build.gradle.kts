plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "lab.peira.tab"
    compileSdk = 35

    defaultConfig {
        applicationId = "lab.peira.tab"
        minSdk = 30
        targetSdk = 35
        versionCode = 2
        versionName = "0.9"
    }

    // Your own signing key, if you made one (tab-app/make-signing-key.sh); otherwise the build's temporary one.
    val keyFile = System.getenv("PEIRA_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }
    signingConfigs {
        if (keyFile != null) {
            create("own") {
                storeFile = keyFile
                storePassword = System.getenv("PEIRA_KEY_PASSWORD")
                keyAlias = "peira"
                keyPassword = System.getenv("PEIRA_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            // A release build can't be attached to and read out by a debugger, which a debug build can.
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("own") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = true
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation(project(":core"))
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
}
