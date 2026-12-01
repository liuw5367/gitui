#!/usr/bin/env bash
# Build, sign, notarize, and staple the macOS app.
#
# Required for distribution:
#   APP_SIGN_IDENTITY  "Developer ID Application: Name (TEAMID)"
#   APP_NOTARY_PROFILE notarytool keychain profile
#
# Optional:
#   APP_VERSION (default 1.0.0), APP_BUILD (default Unix timestamp in seconds)
#   APP_OUT     (default dist)
set -euo pipefail

cd "$(dirname "$0")/.."

VERSION="${APP_VERSION:-1.0.0}"
BUILD="${APP_BUILD:-$(date +%s)}"
OUT="${APP_OUT:-dist}"
NAME="$(/usr/bin/plutil -extract name raw -expect string nsh.json)"
IDENTITY="${APP_SIGN_IDENTITY:-}"
PROFILE="${APP_NOTARY_PROFILE:-}"

if [[ -n "$PROFILE" && -z "$IDENTITY" ]]; then
  echo "error: APP_NOTARY_PROFILE requires APP_SIGN_IDENTITY" >&2
  exit 1
fi

mkdir -p "$OUT"

CARGO_PROFILE_RELEASE_STRIP=symbols nsh package \
  --target macos \
  --out "$OUT" \
  --app-version "$VERSION" \
  --build "$BUILD"

APP="$OUT/$NAME.app"
ZIP="$OUT/${NAME// /-}-$VERSION.zip"

if [[ -n "$IDENTITY" ]]; then
  codesign \
    --force \
    --deep \
    --options runtime \
    --timestamp \
    --sign "$IDENTITY" \
    "$APP"
  codesign --verify --deep --strict --verbose=2 "$APP"
else
  echo "warning: APP_SIGN_IDENTITY unset; keeping nsh's ad-hoc signature" >&2
fi

# Notarization takes a zip of the app; submit before stapling, then re-zip.
ditto -c -k --keepParent "$APP" "$ZIP"

if [[ -n "$PROFILE" ]]; then
  xcrun notarytool submit "$ZIP" \
    --keychain-profile "$PROFILE" \
    --wait
  xcrun stapler staple "$APP"
  xcrun stapler validate "$APP"
  rm -f "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP"
fi

shasum -a 256 "$ZIP"
echo "app: $APP"
echo "zip: $ZIP"
