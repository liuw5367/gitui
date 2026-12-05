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
#   APP_ARCH    (arm64, x86_64, or universal; default host architecture)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLIENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT_DIR="$(cd "$CLIENT_DIR/../.." && pwd)"
cd "$CLIENT_DIR"

VERSION="${APP_VERSION:-1.0.0}"
BUILD="${APP_BUILD:-$(date +%s)}"
OUT="${APP_OUT:-dist}"
NAME="$(/usr/bin/plutil -extract name raw -expect string nsh.json)"
IDENTITY="${APP_SIGN_IDENTITY:-}"
PROFILE="${APP_NOTARY_PROFILE:-}"
ARCH="${APP_ARCH:-}"

if [[ -n "$PROFILE" && -z "$IDENTITY" ]]; then
  echo "error: APP_NOTARY_PROFILE requires APP_SIGN_IDENTITY" >&2
  exit 1
fi

mkdir -p "$OUT"

build_askpass() {
  local rust_target="$1"
  local output="$2"
  if [[ -n "$rust_target" ]]; then
    CARGO_PROFILE_RELEASE_STRIP=symbols cargo build \
      --manifest-path "$ROOT_DIR/Cargo.toml" \
      --package nsh-app \
      --bin gitui-askpass \
      --release \
      --target "$rust_target"
  else
    CARGO_PROFILE_RELEASE_STRIP=symbols cargo build \
      --manifest-path "$ROOT_DIR/Cargo.toml" \
      --package nsh-app \
      --bin gitui-askpass \
      --release
  fi
  local built="$ROOT_DIR/target"
  if [[ -n "$rust_target" ]]; then
    built="$built/$rust_target"
  fi
  local helper="$built/release/gitui-askpass"
  if [[ "$helper" != "$output" ]]; then
    cp "$helper" "$output"
  fi
}

ASKPASS_BUILD="$ROOT_DIR/target/release/gitui-askpass"
mkdir -p "$(dirname "$ASKPASS_BUILD")"
case "$ARCH" in
  "")
    build_askpass "" "$ASKPASS_BUILD"
    ;;
  arm64)
    build_askpass aarch64-apple-darwin "$ASKPASS_BUILD"
    ;;
  x86_64)
    build_askpass x86_64-apple-darwin "$ASKPASS_BUILD"
    ;;
  universal)
    ASKPASS_ARM64="$OUT/.gitui-askpass-arm64"
    ASKPASS_X86_64="$OUT/.gitui-askpass-x86_64"
    build_askpass aarch64-apple-darwin "$ASKPASS_ARM64"
    build_askpass x86_64-apple-darwin "$ASKPASS_X86_64"
    lipo -create "$ASKPASS_ARM64" "$ASKPASS_X86_64" -output "$ASKPASS_BUILD"
    rm -f "$ASKPASS_ARM64" "$ASKPASS_X86_64"
    ;;
  *)
    echo "error: APP_ARCH must be arm64, x86_64, or universal" >&2
    exit 1
    ;;
esac

if [[ -n "$ARCH" ]]; then
  CARGO_PROFILE_RELEASE_STRIP=symbols nsh package \
    --target macos \
    --arch "$ARCH" \
    --out "$OUT" \
    --app-version "$VERSION" \
    --build "$BUILD"
else
  CARGO_PROFILE_RELEASE_STRIP=symbols nsh package \
    --target macos \
    --out "$OUT" \
    --app-version "$VERSION" \
    --build "$BUILD"
fi

APP="$OUT/$NAME.app"
ASKPASS="$APP/Contents/Helpers/gitui-askpass"
ZIP="$OUT/${NAME// /-}-$VERSION.zip"
mkdir -p "$(dirname "$ASKPASS")"
cp "$ASKPASS_BUILD" "$ASKPASS"
chmod 755 "$ASKPASS"

if [[ -n "$IDENTITY" ]]; then
  codesign \
    --force \
    --options runtime \
    --timestamp \
    --sign "$IDENTITY" \
    "$ASKPASS"
  codesign \
    --force \
    --deep \
    --options runtime \
    --timestamp \
    --sign "$IDENTITY" \
    "$APP"
  codesign --verify --deep --strict --verbose=2 "$APP"
else
  echo "warning: APP_SIGN_IDENTITY unset; signing the app and AskPass helper ad hoc" >&2
  codesign --force --sign - "$ASKPASS"
  codesign --force --deep --sign - "$APP"
  codesign --verify --deep --strict --verbose=2 "$APP"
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
