#!/usr/bin/env bash
# Pin the Android eSpeak NG frontend used by the local Piper reader.
set -euo pipefail
dst=$1
sha=e8cf1b31c85a199f3258144bc5c4c23b1ce942c3e5ed7fea7dd0d4227980e285
verify() { echo "$sha  $1" | sha256sum -c - >/dev/null; }
if [[ -f "$dst" ]] && verify "$dst";then exit 0;fi
if [[ ${MAIL_BUILD_OFFLINE:-0} == 1 ]];then echo "Missing verified Piper frontend. Run the reader preparation step." >&2;exit 1;fi
mkdir -p "$(dirname "$dst")"
file=$(mktemp "$dst.XXXXXX")
trap 'rm -f "$file"' EXIT
curl -fsSL --retry 2 https://github.com/csukuangfj/piper-phonemize/releases/download/v1.6.1/piper-phonemize-1.6.1.aar -o "$file"
verify "$file"
mv "$file" "$dst"
