#!/usr/bin/env bash
set -euo pipefail

# One-command standalone Release build & install of PokoBoy onto a paired iPhone
# Usage:
#   ./scripts/install-on-iphone.sh                     # auto-detects connected iPhone & Xcode Team
#   TEAM_ID=XXXXXXXXXX ./scripts/install-on-iphone.sh  # explicit Apple Developer Team ID

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IOS_DIR="$ROOT_DIR/ios"
DERIVED_DIR="$IOS_DIR/DerivedData-Device"
BUNDLE_ID="${BUNDLE_ID:-com.pokoboy.app}"

echo "==> Checking connected iOS devices..."
DEVICE_LINE="$(xcrun devicectl list devices 2>/dev/null | grep -E "connected|available" | grep -v "unavailable" | head -n 1 || true)"
if [[ -z "$DEVICE_LINE" ]]; then
  echo ""
  echo "[!] No unlocked / connected iPhone detected."
  echo "    1) Plug your iPhone into this Mac via USB-C (or wake it on the same Wi-Fi)."
  echo "    2) Unlock the iPhone and tap 'Trust This Computer' if prompted."
  echo "    3) On iOS 16+, make sure Settings -> Privacy & Security -> Developer Mode is ON."
  echo "    4) Re-run: ./scripts/install-on-iphone.sh"
  echo ""
  xcrun devicectl list devices || true
  exit 1
fi

DEVICE_UDID="$(echo "$DEVICE_LINE" | awk '{for(i=1;i<=NF;i++) if($i ~ /^[0-9A-F-]{24,}$/) {print $i; exit}}')"
echo "==> Target iPhone: $DEVICE_LINE"

if [[ -z "${TEAM_ID:-}" ]]; then
  TEAM_ID="$(defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier 2>/dev/null | awk -F'= ' '/teamID/{gsub(/["; ]/, "", $2); print $2; exit}' || true)"
fi
if [[ -z "${TEAM_ID:-}" ]]; then
  echo "[!] Could not auto-detect Apple Developer Team ID."
  echo "    Open ios/NESPocket.xcworkspace in Xcode, pick your Team under Signing & Capabilities, or pass TEAM_ID=..."
  exit 1
fi
echo "==> Using Xcode Development Team: $TEAM_ID (Bundle ID: $BUNDLE_ID)"

echo "==> Building standalone Release PokoBoy.app (bundled JS, zero Metro needed on phone)..."
xcodebuild \
  -workspace "$IOS_DIR/NESPocket.xcworkspace" \
  -scheme NESPocket \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -derivedDataPath "$DERIVED_DIR" \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" \
  CODE_SIGN_STYLE=Automatic \
  build

APP_PATH="$DERIVED_DIR/Build/Products/Release-iphoneos/NESPocket.app"
if [[ ! -d "$APP_PATH" ]]; then
  echo "[!] Build finished but $APP_PATH was not found."
  exit 1
fi

echo "==> Installing PokoBoy onto iPhone ($DEVICE_UDID)..."
xcrun devicectl device install app --device "$DEVICE_UDID" "$APP_PATH"

echo "==> Launching PokoBoy on iPhone..."
xcrun devicectl device process launch --device "$DEVICE_UDID" "$BUNDLE_ID" || true
echo ""
echo "[OK] PokoBoy is installed on your iPhone! Works completely offline with 12 built-in games + QR scan."
