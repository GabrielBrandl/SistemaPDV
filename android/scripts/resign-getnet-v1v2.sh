#!/usr/bin/env bash
# Reassina o APK Getnet com Signature Scheme v1 + v2 (Sunmi P2 / Get Store).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"
APK_IN="${1:-$ROOT/app/build/outputs/apk/getnet/release/app-getnet-release.apk}"

[[ -f "$APK_IN" ]] || { echo "APK não encontrado: $APK_IN" >&2; exit 1; }
[[ -f "$ROOT/keystore.properties" ]] || { echo "Falta keystore.properties" >&2; exit 1; }

storeFile=$(awk -F= '/^storeFile=/{print substr($0,index($0,"=")+1)}' "$ROOT/keystore.properties" | tr -d '\r')
storePassword=$(awk -F= '/^storePassword=/{print substr($0,index($0,"=")+1)}' "$ROOT/keystore.properties" | tr -d '\r')
keyAlias=$(awk -F= '/^keyAlias=/{print substr($0,index($0,"=")+1)}' "$ROOT/keystore.properties" | tr -d '\r')
keyPassword=$(awk -F= '/^keyPassword=/{print substr($0,index($0,"=")+1)}' "$ROOT/keystore.properties" | tr -d '\r')
KS="$ROOT/$storeFile"

if [[ -z "${ANDROID_HOME:-}" ]]; then
  if [[ -d "$HOME/Library/Android/sdk" ]]; then
    ANDROID_HOME="$HOME/Library/Android/sdk"
  else
    ANDROID_HOME="$REPO/.tools/android-sdk"
  fi
fi
if [[ -z "${JAVA_HOME:-}" ]]; then
  if [[ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]]; then
    JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
  else
    JAVA_HOME="$REPO/.tools/jdk-17.0.13+11/Contents/Home"
  fi
fi
BUILD_TOOLS=""
for candidate in "$ANDROID_HOME/build-tools/34.0.0" "$ANDROID_HOME/build-tools/35.0.0"; do
  if [[ -x "$candidate/apksigner" ]]; then
    BUILD_TOOLS="$candidate"
    break
  fi
done
if [[ -z "$BUILD_TOOLS" ]]; then
  BUILD_TOOLS=$(ls -d "$ANDROID_HOME/build-tools/"* 2>/dev/null | tail -1)
fi
export PATH="$JAVA_HOME/bin:$PATH"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

WORK="$TMP/work.apk"
ALIGNED="$TMP/aligned.apk"
SIGNED="$TMP/signed.apk"

cp "$APK_IN" "$WORK"
zip -d "$WORK" 'META-INF/*.RSA' 'META-INF/*.SF' 'META-INF/MANIFEST.MF' \
  'META-INF/*.DSA' 'META-INF/*.EC' 2>/dev/null || true

"$BUILD_TOOLS/zipalign" -f -p 4 "$WORK" "$ALIGNED"

"$BUILD_TOOLS/apksigner" sign \
  --ks "$KS" \
  --ks-key-alias "$keyAlias" \
  --ks-pass "pass:$storePassword" \
  --key-pass "pass:$keyPassword" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled false \
  --min-sdk-version 1 \
  --out "$SIGNED" \
  "$ALIGNED"

"$BUILD_TOOLS/apksigner" verify --verbose --min-sdk-version 1 "$SIGNED"

V1=$("$BUILD_TOOLS/apksigner" verify --verbose --min-sdk-version 1 "$SIGNED" 2>&1 | grep -c "v1 scheme (JAR signing): true" || true)
V2=$("$BUILD_TOOLS/apksigner" verify --verbose --min-sdk-version 1 "$SIGNED" 2>&1 | grep -c "v2 scheme (APK Signature Scheme v2): true" || true)
if [[ "$V1" -lt 1 || "$V2" -lt 1 ]]; then
  echo "ERRO: esperava v1=true e v2=true" >&2
  exit 1
fi

mkdir -p "$REPO/apks/getnet"
cp -f "$SIGNED" "$REPO/apks/getnet/PDV-Getnet.apk"
VN=$("$BUILD_TOOLS/aapt" dump badging "$SIGNED" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -1)
cp -f "$SIGNED" "$REPO/apks/getnet/PDV-Getnet-${VN}.apk"
echo "OK: apks/getnet/PDV-Getnet.apk (versionName=$VN)"
echo "Assinatura: v1 + v2"
