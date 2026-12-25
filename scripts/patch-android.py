#!/usr/bin/env python3
"""Post-`tauri android init` patches, run by CI before building the APK:

1. AndroidManifest.xml
   - INTERNET + CAMERA permissions (camera is needed by the QR scanner plugin)
   - android:usesCleartextTraffic="true" on <application>, so the app may open
     the plain ws:// connection to your Windows PC on the LAN.
2. app/build.gradle.kts
   - Adds a `release` signing config backed by gen/android/keystore.properties
     (created by the workflow from CI secrets, per Tauri's signing docs) and
     applies it to release builds.
"""
import pathlib
import re
import sys

root = pathlib.Path("src-tauri/gen/android")
manifest = root / "app/src/main/AndroidManifest.xml"
gradle = root / "app/build.gradle.kts"

if not manifest.exists():
    sys.exit(f"Android manifest not found at {manifest} — run `tauri android init` first.")
if not gradle.exists():
    sys.exit(f"build.gradle.kts not found at {gradle} — run `tauri android init` first.")

# ---- Manifest -------------------------------------------------------------
xml = manifest.read_text()
if "usesCleartextTraffic" not in xml:
    xml = xml.replace("<application", '<application android:usesCleartextTraffic="true"', 1)
for perm in (
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
):
    name = re.search(r'android\.permission\.(\w+)', perm).group(1)
    if f"android.permission.{name}" not in xml:
        xml = xml.replace('<application', f"{perm}\n    <application", 1)
if "android.hardware.camera" not in xml:
    xml = xml.replace(
        "<application",
        '<uses-feature android:name="android.hardware.camera" android:required="false" />\n    <application',
        1,
    )
manifest.write_text(xml)

# ---- Gradle signing -------------------------------------------------------
kts = gradle.read_text()
if "import java.io.FileInputStream" not in kts:
    kts = "import java.io.FileInputStream\n" + kts

signing_block = """
signingConfigs {
    create("release") {
        val keystorePropertiesFile = rootProject.file("keystore.properties")
        val keystoreProperties = Properties()
        if (keystorePropertiesFile.exists()) {
            keystoreProperties.load(FileInputStream(keystorePropertiesFile))
        }
        keyAlias = keystoreProperties["keyAlias"] as String
        keyPassword = keystoreProperties["password"] as String
        storeFile = file(keystoreProperties["storeFile"] as String)
        storePassword = keystoreProperties["password"] as String
    }
}

"""
if "create(\"release\")" not in kts and "signingConfigs" not in kts:
    if "buildTypes {" in kts:
        kts = kts.replace("buildTypes {", signing_block + "buildTypes {", 1)
    else:
        kts += signing_block

if "signingConfig = signingConfigs.getByName(\"release\")" not in kts:
    kts, n = re.subn(
        r'(getByName\("release"\)\s*\{)',
        r'\1\n            signingConfig = signingConfigs.getByName("release")',
        kts,
        count=1,
    )
    if n == 0:
        print("WARNING: could not find release buildType to attach signing config", file=sys.stderr)

gradle.write_text(kts)
print("patched Android manifest + gradle signing config")
