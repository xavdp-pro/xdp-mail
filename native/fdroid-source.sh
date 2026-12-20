#!/usr/bin/env bash
# Keep the C++ library sources and licenses in the build tree for review.
set -euo pipefail
cd "$(dirname "$0")/.."
dest=native/llama.cpp-b13540
verify() {
  local sum
  [[ -d "$1" && ! -L "$1" ]] || { echo 'Missing F-Droid native source tree' >&2; return 1; }
  [[ -z $(find "$1" ! -type d ! -type f -print -quit) ]] || { echo 'Unexpected native source file type' >&2; return 1; }
  sum=$(cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)
  [[ ${sum%% *} == 6ea18a2bec352aa8a6efea4fd57d264b0a130d066d716d4d9ab2cb8a0060ef03 ]] ||
    { echo 'Unexpected F-Droid native sources' >&2; return 1; }
}
if [[ ${1:-} == verify || -e "$dest" ]]; then
  verify "$dest"
  exit 0
fi
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
export MAIL_BUILD_DIR=${MAIL_BUILD_DIR:-"$temp"}
bash native/build.sh prepare
mkdir "$temp/src"
tar xf "$MAIL_BUILD_DIR/llama.tar.gz" -C "$temp/src" --strip-components=1 \
  llama.cpp-b13540/{CMakeLists.txt,LICENSE,licenses,cmake,ggml,include,src,vendor}
verify "$temp/src"
mv -T "$temp/src" "$dest"
