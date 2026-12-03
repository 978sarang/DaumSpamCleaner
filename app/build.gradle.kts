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
        versionCode = 4
        versionName = "1.1.0"
    }

    // 비공개 서명 키: release.p12 는 암호화돼 있고, 비밀번호는 GitHub Secrets(SIGNING_PASSWORD)에만 있음
    val signingPassword: String? = System.getenv("SIGNING_PASSWORD")
    signingConfigs {
        create("release") {
            storeFile = file("release.p12")
            storeType = "PKCS12"
            storePassword = signingPassword
            keyAlias = "daumspam"
            keyPassword = signingPassword
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (!signingPassword.isNullOrEmpty()) signingConfig = signingConfigs.getByName("release")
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

dependencies {
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    testImplementation("junit:junit:4.13.2")
}
