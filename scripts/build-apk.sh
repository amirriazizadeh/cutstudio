#!/usr/bin/env bash
set -euo pipefail

echo "1/5 Building CutStudio web bundle for Capacitor APK..."
CAPACITOR_BUILD=true npm run build

echo "2/5 Installing Capacitor 7 CLI and Android platform..."
npm install --no-save @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7

echo "3/5 Preparing native Android project..."
if [ ! -d "android" ]; then
  npx cap add android
fi
node scripts/prepare-android.mjs
npx cap sync android

echo "4/5 Building Debug APK with Gradle..."
chmod +x android/gradlew
(cd android && ./gradlew assembleDebug --no-daemon)

echo "5/5 Copying APK to project root..."
cp android/app/build/outputs/apk/debug/app-debug.apk ./CutStudio-debug.apk
echo "Done! Installable APK ready at: ./CutStudio-debug.apk"
