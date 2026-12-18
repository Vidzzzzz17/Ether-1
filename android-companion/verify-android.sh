#!/usr/bin/env bash
set -euo pipefail
apk="$(realpath "$1")"
tests="$(realpath "$2")"
package=dev.substrate.edith.companion
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
tools="$sdk/cmdline-tools/latest/bin"
if [ ! -x "$tools/sdkmanager" ]; then tools="$(dirname "$(find "$sdk/cmdline-tools" -type f -path '*/bin/sdkmanager' | sort -V | tail -n1)")"; fi
export PATH="$tools:$sdk/platform-tools:$PATH"
test -c /dev/kvm
sudo chown "$(id -u)" /dev/kvm
image='system-images;android-35;google_apis;x86_64'
"$tools/sdkmanager" --install emulator platform-tools "$image" 'build-tools;35.0.0'
"$sdk/build-tools/35.0.0/apksigner" verify --verbose "$apk"
"$sdk/build-tools/35.0.0/aapt" dump badging "$apk" | grep -F "package: name='$package'"
export ANDROID_USER_HOME="$RUNNER_TEMP/edith-android-user"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | "$tools/avdmanager" create avd --force --name edith-ci --package "$image" --path "$ANDROID_AVD_HOME/edith-ci.avd"
"$sdk/emulator/emulator" -avd edith-ci -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader -memory 2048 -cores 2 -no-metrics >"$RUNNER_TEMP/edith-emulator.log" 2>&1 &
pid=$!
cleanup(){ result=$?; if [ "$result" -ne 0 ]; then tail -100 "$RUNNER_TEMP/edith-emulator.log"; adb logcat -d -t 500 || true; fi; adb emu kill >/dev/null 2>&1 || kill "$pid" 2>/dev/null || true; }
trap cleanup EXIT
for _ in $(seq 1 85); do
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" = 1 ]; then break; fi
  kill -0 "$pid" 2>/dev/null; sleep 3
done
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
adb install "$apk"
adb install "$tests"
adb shell appwidget grantbind --package "$package"
adb shell am instrument -w -r "$package.test/$package.CompanionTest" | tee "$RUNNER_TEMP/edith-android-test.txt"
grep -F 'PASS actual Android UI calculator/statistics and rendered WidgetHost shortcut; no network permission.' "$RUNNER_TEMP/edith-android-test.txt"
grep -F 'INSTRUMENTATION_CODE: -1' "$RUNNER_TEMP/edith-android-test.txt"
