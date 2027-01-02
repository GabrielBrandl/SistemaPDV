#!/usr/bin/env bash
# Gera o APK assinado para a Get Store (Get Smart / NFC).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"
cd "$ROOT"

if [[ ! -f local.properties ]]; then
  if [[ -d "${ANDROID_HOME:-}" ]]; then
    echo "sdk.dir=${ANDROID_HOME}" > local.properties
  elif [[ -d "${HOME}/Library/Android/sdk" ]]; then
    echo "sdk.dir=${HOME}/Library/Android/sdk" > local.properties
  else
    echo "Crie android/local.properties com sdk.dir=... (Android SDK)" >&2
    exit 1
  fi
fi

if [[ ! -f keystore.properties ]]; then
  echo "Crie android/keystore.properties a partir de keystore.properties.example" >&2
  exit 1
fi

if ! ls app/libs/libposdigital*.aar >/dev/null 2>&1; then
  echo "AVISO: libposdigital-*.aar não está em android/app/libs/." >&2
  echo "O APK será gerado, mas o NFC Getnet (SDK Mifare) só entra depois do AAR oficial." >&2
  echo "Portal: https://getstore.getnet.com.br/ → Downloads → SDK de Hardware" >&2
fi

chmod +x ./gradlew
./gradlew :app:assembleGetnetRelease --no-daemon

APK="$ROOT/app/build/outputs/apk/getnet/release/app-getnet-release.apk"
if [[ ! -f "$APK" ]]; then
  echo "APK não gerado" >&2
  exit 1
fi

# Get Store / Sunmi P2: v1 + v2
chmod +x "$ROOT/scripts/resign-getnet-v1v2.sh"
"$ROOT/scripts/resign-getnet-v1v2.sh" "$APK"

echo ""
echo "APK Getnet pronto:"
echo "  $REPO/apks/getnet/PDV-Getnet.apk"
echo "  package: br.com.pyrou.sistemapdv.getnet"
echo "  Assinatura: v1 + v2"
