plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "kr.ky.daumspam"
    compileSdk = 34

    defaultConfig {
        applicationId = "kr.ky.daumspam"
        minSdk = 26
        targetSdk = 34
        versionCode = 12
        versionName = "1.16.2"
    }

    // 서명: 공개 debug 키 (개인용). v1.0.x 와 같은 키라 기존 앱 위에 덮어 설치됩니다.
    signingConfigs {
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")   // 디버그 기능은 끄고, 같은 키로 서명
        }
    }

    // 판정·학습 코드는 PC 확장프로그램 폴더의 rules.js, core.js 를 그대로 앱에 넣어 씀
    sourceSets {
        getByName("main") {
            assets.srcDirs("src/main/assets", "build/coreAssets")
        }
    }
    lint {
        // 릴리스 빌드 때 lint 경고로 빌드가 멈추지 않게
        checkReleaseBuilds = false
        abortOnError = false
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

// chrome-extension/rules.js, core.js → 앱 assets (한 곳에서 고치면 PC·앱 둘 다 반영)
val copyCore by tasks.registering(Copy::class) {
    from("../chrome-extension") { include("rules.js", "core.js") }
    into(layout.buildDirectory.dir("coreAssets"))
}
tasks.named("preBuild") { dependsOn(copyCore) }

dependencies {
    implementation("androidx.work:work-runtime-ktx:2.9.1")
}
