#!/usr/bin/env bash
# Produce unsigned review artifacts only. Never sign, install or submit.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  fdroid) task=assembleRelease ;;
  play) task=bundleRelease ;;
  *) echo 'Usage: bash scripts/store-build.sh fdroid|play' >&2;exit 2 ;;
esac
./node_modules/.bin/vite build --mode "$1"
./node_modules/.bin/cap sync android
cd android
./gradlew --max-workers=2 -PmailChannel="$1" ":app:$task"
