#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root="$RUNNER_TEMP/llama-pinned"
git clone --depth 1 --branch b13435 https://github.com/ggml-org/llama.cpp.git "$root"
test "$(git -C "$root" rev-parse HEAD)" = "0c93da0d76cbbb62489684e048407cfeff73bd31"
mkdir -p app/src/main/assets/licenses
cp "$root/LICENSE" app/src/main/assets/licenses/llama.cpp.txt
for abi in arm64-v8a x86_64; do
  build="$RUNNER_TEMP/native-$abi"
  cmake -S native -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_HOME/build/cmake/android.toolchain.cmake" -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-26 -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON -DANDROID_STL=c++_static -DLLAMA_ROOT="$root" -DGGML_CPU_ARM_ARCH=armv8-a
  cmake --build "$build" --target substrate_model -j2
  mkdir -p "app/src/main/jniLibs/$abi"
  cp "$build/libsubstrate_model.so" "app/src/main/jniLibs/$abi/"
done
