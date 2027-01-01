import java.security.KeyStore
import java.security.MessageDigest

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "fr.jlambert.k1remote"
    compileSdk = 35

    defaultConfig {
        applicationId = "fr.jlambert.k1remote.essai"   // appli d'essai, installable à côté de K1 Remote (0.63)
        minSdk = 24
        targetSdk = 35
        versionCode = 104
        versionName = "0.96.1-essai"
    }

    // Signature : clé de débogage de la machine (~/.android/debug.keystore). Sur le téléphone, c'est la clé commune ;
    // GitHub signe avec la même (secret CLE_APK). Voir SIGNATURE.md.
    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all {
                // Robolectric télécharge ses images Android depuis le même miroir
                it.systemProperty("robolectric.dependency.repo.url", "https://maven-central.storage-download.googleapis.com/maven2/")
            }
        }
    }
}

// Tests seulement (rien n'est ajouté à l'appli) : captures d'écran de référence sous Robolectric.
dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}

// Aucune dépendance externe : la liaison USB CDC-ACM est codée directement
// avec android.hardware.usb.

// Une fois l'empreinte commune notée dans signature-commune.txt, une compilation signée autrement s'arrête avant de
// produire un APK impossible à installer par-dessus l'autre. Sur GitHub (CI), la signature est posée et contrôlée après.
val commune = rootProject.file("signature-commune.txt").takeIf { it.exists() }?.readText()?.uppercase()?.filter { it in "0123456789ABCDEF" }.orEmpty()
if (commune.length == 64 && System.getenv("CI") == null) tasks.matching { it.name == "packageDebug" }.configureEach {
    doFirst {
        val dir = System.getenv("ANDROID_USER_HOME")?.let { File(it) } ?: File(System.getProperty("user.home"), ".android")
        val ks = File(dir, "debug.keystore")
        val here = runCatching {
            val k = KeyStore.getInstance(ks, "android".toCharArray())
            MessageDigest.getInstance("SHA-256").digest(k.getCertificate(k.aliases().nextElement()).encoded).joinToString("") { b -> "%02X".format(b) }
        }.getOrNull()
        if (here != commune) throw GradleException("Clé de signature différente de la clé commune. Remettez-la : sh outils/cle-commune.sh restaurer (voir SIGNATURE.md)")
    }
}
