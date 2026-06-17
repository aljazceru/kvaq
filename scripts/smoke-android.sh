#!/usr/bin/env bash
# Kvaq — Phase 0 e2e smoke test (adb layer, no MQTT broker needed).
# Builds the APK, installs it, runs the in-app self-test, and asserts the
# QVAC worker booted, a model loaded, and a streaming completion reached the
# RN client. Pass = the entire QVAC-on-Android stack works.
#
# Usage: ./scripts/smoke-android.sh [device-serial]
set -euo pipefail
DEV="${1:-${ANDROID_SERIAL:-}}"
ADB=(adb); [ -n "$DEV" ] && ADB=(adb -s "$DEV")
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
cd "$(dirname "$0")/.."

echo "▸ bundle JS"
npx react-native bundle --platform android --dev false --entry-file index.ts \
  --bundle-output android/app/src/main/assets/index.android.bundle \
  --assets-dest android/app/src/main/res/ >/dev/null

echo "▸ assembleDebug"
(cd android && ./gradlew :app:assembleDebug --no-daemon -q)

APK=android/app/build/outputs/apk/debug/app-debug.apk
PKG=io.kvaq.app
echo "▸ install"
"${ADB[@]}" uninstall "$PKG" >/dev/null 2>&1 || true
"${ADB[@]}" install -r "$APK" >/dev/null

echo "▸ launch + run self-test"
"${ADB[@]}" logcat -c
"${ADB[@]}" shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 5
# tap the "Run self-test" button (y~286 on a 1080-wide Pixel)
"${ADB[@]}" shell input tap 540 286

echo "▸ waiting for pass criteria (up to ~5 min for first model download)…"
PASS=0
for i in $(seq 1 30); do
  sleep 10
  log=$("${ADB[@]}" logcat -d 2>/dev/null)
  if echo "$log" | grep -q "tokenStream drained: [0-9]\+ tokens"; then
    echo "✅ PASS — $(echo "$log" | grep -o 'tokenStream drained: [0-9]* tokens, [0-9]* chars' | tail -1)"
    echo "   model load: $(echo "$log" | grep -o 'kind=loadModel.*completed' | tail -1)"
    PASS=1; break
  fi
  if echo "$log" | grep -qiE "FATAL|UnsatisfiedLinkError"; then
    echo "❌ FAIL — native crash:"; echo "$log" | grep -iE "FATAL|UnsatisfiedLink" | tail -3
    exit 1
  fi
done
[ "$PASS" = 1 ] || { echo "❌ FAIL — no streamed completion within timeout"; exit 1; }
