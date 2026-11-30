#!/usr/bin/env bash
# Archive, export, and upload the iOS companion to TestFlight.
# Expects env: VERSION, IOS_TEAM_ID, IOS_* signing secrets, APP_STORE_CONNECT_*.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IOS_DIR="$ROOT/ios"
DIST="$ROOT/dist"
RUNNER_TEMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
mkdir -p "$DIST" "$RUNNER_TEMP"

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
[[ -z "${IOS_DISTRIBUTION_P12:-}" ]] && missing+=(IOS_DISTRIBUTION_P12)
[[ -z "${IOS_DISTRIBUTION_P12_PASSWORD:-}" ]] && missing+=(IOS_DISTRIBUTION_P12_PASSWORD)
[[ -z "${IOS_PROVISIONING_PROFILE:-}" ]] && missing+=(IOS_PROVISIONING_PROFILE)
[[ -z "${IOS_TEAM_ID:-}" ]] && missing+=(IOS_TEAM_ID)

if ((${#missing[@]} > 0)); then
  write_status "ios/ is present but secrets are incomplete: ${missing[*]}.
See ios/README.md for App ID, Distribution cert/profile, and GitHub secret names."
  echo "::warning::iOS TestFlight skipped — secrets incomplete (${missing[*]})."
  exit 0
fi

VERSION="${VERSION:-0.0.0}"
node "$ROOT/scripts/bump-shared-version.mjs" --set "$VERSION"

KEYCHAIN_PASSWORD="$(openssl rand -base64 24)"
KEYCHAIN_PATH="$RUNNER_TEMP/fcm-ios.keychain-db"
P12_PATH="$RUNNER_TEMP/ios-dist.p12"
PROFILE_PATH="$RUNNER_TEMP/ios.mobileprovision"
API_KEY_DIR="$HOME/.appstoreconnect/private_keys"
API_KEY_PATH="$API_KEY_DIR/AuthKey_${APP_STORE_CONNECT_KEY_ID}.p8"

mkdir -p "$API_KEY_DIR"
printf '%s\n' "$APP_STORE_CONNECT_PRIVATE_KEY" > "$API_KEY_PATH"
chmod 600 "$API_KEY_PATH"

echo "$IOS_DISTRIBUTION_P12" | base64 --decode > "$P12_PATH"
echo "$IOS_PROVISIONING_PROFILE" | base64 --decode > "$PROFILE_PATH"

security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
security set-keychain-settings -lut 21600 "$KEYCHAIN_PATH"
security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"
security import "$P12_PATH" -P "$IOS_DISTRIBUTION_P12_PASSWORD" -A -t cert -f pkcs12 -k "$KEYCHAIN_PATH"
security list-keychains -d user -s "$KEYCHAIN_PATH" $(security list-keychains -d user | sed -e s/\"//g)
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KEYCHAIN_PASSWORD" "$KEYCHAIN_PATH"

PROFILE_UUID=$(/usr/libexec/PlistBuddy -c 'Print UUID' /dev/stdin <<< "$(security cms -D -i "$PROFILE_PATH")")
PROFILE_NAME=$(/usr/libexec/PlistBuddy -c 'Print Name' /dev/stdin <<< "$(security cms -D -i "$PROFILE_PATH")")
mkdir -p "$HOME/Library/MobileDevice/Provisioning Profiles"
cp "$PROFILE_PATH" "$HOME/Library/MobileDevice/Provisioning Profiles/${PROFILE_UUID}.mobileprovision"
echo "Installed profile: $PROFILE_NAME ($PROFILE_UUID)"

EXPORT_PLIST="$RUNNER_TEMP/ExportOptions.plist"
cp "$IOS_DIR/ExportOptions.plist" "$EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :teamID $IOS_TEAM_ID" "$EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :provisioningProfiles:local.figma.consolemonitor $PROFILE_NAME" "$EXPORT_PLIST"

ARCHIVE_PATH="$RUNNER_TEMP/FigmaConsoleMonitor.xcarchive"
IPA_DIR="$RUNNER_TEMP/ipa"
rm -rf "$ARCHIVE_PATH" "$IPA_DIR"
mkdir -p "$IPA_DIR"

cd "$IOS_DIR"
xcodebuild \
  -project FigmaConsoleMonitor.xcodeproj \
  -scheme FigmaConsoleMonitor \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE_PATH" \
  DEVELOPMENT_TEAM="$IOS_TEAM_ID" \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY="iPhone Distribution" \
  PROVISIONING_PROFILE_SPECIFIER="$PROFILE_NAME" \
  archive

xcodebuild \
  -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportPath "$IPA_DIR" \
  -exportOptionsPlist "$EXPORT_PLIST"

IPA="$(find "$IPA_DIR" -name '*.ipa' | head -n 1)"
if [[ -z "$IPA" ]]; then
  write_status "Archive exported but no .ipa was produced."
  echo "::error::No IPA after export."
  exit 1
fi

cp "$IPA" "$DIST/FigmaConsoleMonitor-${VERSION}.ipa"

echo "Uploading $IPA to TestFlight…"
xcrun altool --upload-app \
  --type ios \
  --file "$IPA" \
  --apiKey "$APP_STORE_CONNECT_KEY_ID" \
  --apiIssuer "$APP_STORE_CONNECT_ISSUER_ID"

write_status "Uploaded FigmaConsoleMonitor ${VERSION} to App Store Connect / TestFlight.
IPA also attached to this GitHub Release as FigmaConsoleMonitor-${VERSION}.ipa (for reference; install via TestFlight).
Profile: ${PROFILE_NAME}"
echo "iOS TestFlight upload complete."
