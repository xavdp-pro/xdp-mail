#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cache=${MAIL_BUILD_DIR:-"$PWD/android/.gradle/mail-native-b13540"}
mkdir -p "$cache"
cache=$(realpath "$cache")
if [[ ${1:-} == fdroid ]]; then
 bash native/fdroid-source.sh verify
 src="$PWD/native/llama.cpp-b13540"
else
 cd "$cache"
 if [[ ! -f llama.tar.gz ]]; then
  if [[ ${MAIL_BUILD_OFFLINE:-0} == 1 ]]; then
   echo 'Missing llama.cpp source archive. Run bash native/build.sh prepare before the offline build.' >&2
   exit 1
  fi
  curl -fsSL --retry 2 https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/b13540 -o llama.tar.gz.tmp
  mv llama.tar.gz.tmp llama.tar.gz
 fi
 echo '40a9ff079b3ea4b0f96b3268032ae9ba768858cd0a073b6c1831e7e1f2a18dda  llama.tar.gz' | sha256sum -c -
 if [[ ${1:-} == prepare ]]; then exit 0; fi
 src="$cache/llama.cpp-b13540"
 if [[ ! -d "$src" ]]; then tar xf llama.tar.gz; fi
 cd - >/dev/null
fi
options=(-DFETCHCONTENT_FULLY_DISCONNECTED=ON -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DLLAMA_BUILD_COMMON=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=OFF -DGGML_LLAMAFILE=OFF -DGGML_BACKEND_DL=OFF -DGGML_CCACHE=OFF -DLLAMA_BUILD_TOOLS=OFF -DLLAMA_OPENSSL=OFF -DGGML_CPU_KLEIDIAI=OFF)
abi=arm64-v8a
if [[ ${1:-} == host || ${1:-} == worker ]]; then
 build="$cache/host"
 cmake -S "$src" -B "$build" "${options[@]}" -DCMAKE_CXX_FLAGS_RELEASE="-O1 -DNDEBUG"
 compiler=(c++ -DMAIL_SMOKE)
 dest="$cache/smoke"
 if [[ ${1:-} == worker ]]; then
  compiler=(c++ -DMAIL_WORKER)
  dest="$cache/mail-cpu"
 fi
 flags=(-pthread -ldl)
else
 build="$cache/arm"
 if [[ ${1:-} == fdroid ]]; then
  build="$cache/arm-fdroid"
  # The extracted library belongs to the pinned upstream tag, not the parent Git repository.
  map="-ffile-prefix-map=$src=llama.cpp-b13540"
  options+=(-DLLAMA_BUILD_APP=OFF -DGIT_EXE=OFF -DLLAMA_BUILD_COMMIT=b13540 -DLLAMA_BUILD_NUMBER=13540
    -DCMAKE_DISABLE_FIND_PACKAGE_Git=ON -DGIT_EXECUTABLE=OFF "-DCMAKE_C_FLAGS=$map" "-DCMAKE_CXX_FLAGS=$map")
 fi
 ndk="${ANDROID_NDK_HOME:-${ANDROID_HOME:-$HOME/Android/Sdk}/ndk/27.2.12479018}"
 if ! grep -Eq '^Pkg.Revision[[:space:]]*=[[:space:]]*27\.2\.12479018[[:space:]]*$' "$ndk/source.properties"; then
  echo 'XDP Mail requires Android NDK 27.2.12479018' >&2
  exit 1
 fi
 cmake -S "$src" -B "$build" "${options[@]}" "-DCMAKE_TOOLCHAIN_FILE=$ndk/build/cmake/android.toolchain.cmake" -DANDROID_ABI=$abi -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_static -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON
 compiler=("$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android26-clang++" -DMAIL_INFERENCE native/capability.cpp -shared -fPIC -static-libstdc++ -Wl,-z,max-page-size=16384 -Wl,--no-undefined -Wl,--exclude-libs,ALL -s)
 dest="android/app/build/generated/mailJni/$abi/libmailai.so"
 mkdir -p "$(dirname "$dest")"
 flags=(-llog -landroid -ldl)
fi
ninja -C "$build" -j3 llama
"${compiler[@]}" -std=c++17 -O2 -I"$src/include" -I"$src/ggml/include" native/mail.cpp -Wl,--start-group "$build/src/libllama.a" "$build"/ggml/src/libggml*.a -Wl,--end-group "${flags[@]}" -o "$dest"
if [[ ${1:-} != host && ${1:-} != worker ]]; then
 for pair in armeabi-v7a:armv7a-linux-androideabi x86:i686-linux-android x86_64:x86_64-linux-android; do
  dir="android/app/build/generated/mailJni/${pair%:*}"
  mkdir -p "$dir"
  "$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/${pair#*:}26-clang++" -shared -fPIC -nostdlib++ -Wl,-z,max-page-size=16384 -s native/capability.cpp -o "$dir/libmailai.so"
 done
fi
