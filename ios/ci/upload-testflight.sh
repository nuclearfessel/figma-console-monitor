#!/usr/bin/env bash
# Fastlane TestFlight upload — same pattern as Shopped / TimeIt.
# Only APP_STORE_CONNECT_* secrets are required; cert + profile are minted via the API key.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IOS_DIR="$ROOT/ios"
DIST="$ROOT/dist"
mkdir -p "$DIST"

STATUS="$DIST/IOS-TESTFLIGHT-STATUS.txt"
write_status() { printf '%s\n' "$*" > "$STATUS"; }

if [[ ! -d "$IOS_DIR/FigmaConsoleMonitor.xcodeproj" ]]; then
  write_status "iOS companion not in this repo yet (no ios/ project)."
  echo "Skipping iOS TestFlight — no xcodeproj."
  exit 0
fi

missing=()
[[ -z "${APP_STORE_CONNECT_KEY_ID:-}" ]] && missing+=(APP_STORE_CONNECT_KEY_ID)
[[ -z "${APP_STORE_CONNECT_ISSUER_ID:-}" ]] && missing+=(APP_STORE_CONNECT_ISSUER_ID)
[[ -z "${APP_STORE_CONNECT_PRIVATE_KEY:-}" ]] && missing+=(APP_STORE_CONNECT_PRIVATE_KEY)

if ((${#missing[@]} > 0)); then
  write_status "ios/ is present but APP_STORE_CONNECT_* secrets are incomplete: ${missing[*]}."
  echo "::warning::iOS TestFlight skipped — ASC secrets incomplete (${missing[*]})."
  exit 0
fi

VERSION="${VERSION:-${BUILD_NAME:-}}"
if [[ -z "$VERSION" ]]; then
  VERSION="$(node "$ROOT/scripts/bump-shared-version.mjs" --print)"
fi
BUILD_NUMBER="${BUILD_NUMBER:-$(node "$ROOT/scripts/bump-shared-version.mjs" --print-code)}"

node "$ROOT/scripts/bump-shared-version.mjs" --set "$VERSION" --code "$BUILD_NUMBER"

export BUILD_NAME="$VERSION"
export BUILD_NUMBER
export APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_PRIVATE_KEY

cd "$IOS_DIR"
set +e
LANE_LOG="$(mktemp)"
bundle exec fastlane testflight_release 2>&1 | tee "$LANE_LOG"
lane_rc=${PIPESTATUS[0]}
set -e

IPA="$DIST/FigmaConsoleMonitor-${VERSION}.ipa"
if [[ ! -f "$IPA" ]]; then
  # gym may place the IPA under ios/dist when cwd differs — normalize.
  FOUND="$(find "$IOS_DIR" "$DIST" "$ROOT" -name "FigmaConsoleMonitor-${VERSION}.ipa" 2>/dev/null | head -n 1 || true)"
  if [[ -n "$FOUND" ]]; then
    mkdir -p "$DIST"
    cp "$FOUND" "$IPA"
  fi
fi

if [[ $lane_rc -ne 0 ]]; then
  if grep -Eqi "already been used|must be higher than the previously uploaded version|ATTRIBUTE\.INVALID\.DUPLICATE" "$LANE_LOG"; then
    write_status "FigmaConsoleMonitor ${VERSION} (build ${BUILD_NUMBER}) was already on TestFlight — skipped re-upload.
Bundle ID: com.nuclearfessel.figmaconsolemonitor
Install from the TestFlight app once Apple finishes processing."
    echo "::warning::iOS build ${BUILD_NUMBER} already uploaded to TestFlight; treating as success."
    rm -f "$LANE_LOG"
    exit 0
  fi
  write_status "Fastlane TestFlight upload failed for ${VERSION} (build ${BUILD_NUMBER}). See Actions log."
  echo "::error::iOS TestFlight upload failed."
  rm -f "$LANE_LOG"
  exit "$lane_rc"
fi
rm -f "$LANE_LOG"

if [[ ! -f "$IPA" ]]; then
  write_status "Fastlane finished but FigmaConsoleMonitor-${VERSION}.ipa was not found."
  echo "::error::No IPA after Fastlane."
  exit 1
fi

write_status "Uploaded FigmaConsoleMonitor ${VERSION} (build ${BUILD_NUMBER}) to App Store Connect / TestFlight via Fastlane.
Bundle ID: com.nuclearfessel.figmaconsolemonitor
Install from the TestFlight app once Apple finishes processing."
echo "iOS TestFlight upload complete."
