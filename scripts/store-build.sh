#!/usr/bin/env bash
# Produce unsigned review artifacts only. Never sign, install or submit.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  fdroid) task=assembleRelease ;;
  play) task=bundleRelease ;;
  *) echo 'Usage: bash scripts/store-build.sh fdroid|play' >&2;exit 2 ;;
esac
# Fetch and verify the pinned source separately from the native compilation.
if [[ $1 == fdroid ]]; then bash native/fdroid-source.sh; else bash native/build.sh prepare; fi
gradle_flags=()
if [[ ${MAIL_BUILD_OFFLINE:-0} == 1 ]]; then gradle_flags+=(--offline); fi
./node_modules/.bin/vite build --mode "$1"
./node_modules/.bin/cap sync android
cd android
./gradlew "${gradle_flags[@]}" --max-workers=2 -PmailChannel="$1" ":app:$task"
