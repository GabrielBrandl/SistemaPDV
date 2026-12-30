#!/usr/bin/env bash
# Gera o APK assinado para homologação / loja SmartApp (Mercado Pago Point).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"
OUT_DIR="$REPO/apks/mercadopago"
cd "$ROOT"

# Prefer Homebrew OpenJDK 17 when system Java is missing
if [[ -z "${JAVA_HOME:-}" ]]; then
  if [[ -d /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ]]; then
    export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
  elif [[ -d /usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ]]; then
    export JAVA_HOME=/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
  fi
fi
if [[ -n "${JAVA_HOME:-}" ]]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi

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

KS_FILE="$(grep -E '^storeFile=' keystore.properties | cut -d= -f2- | tr -d '[:space:]')"
KS_PATH="$ROOT/${KS_FILE}"
if [[ ! -f "$KS_PATH" ]]; then
  echo "Keystore não encontrado: $KS_PATH" >&2
  echo "Gere com: keytool -genkeypair -v -keystore app/pdv-cielo.jks -alias pdvcashless -keyalg RSA -keysize 2048 -validity 10000" >&2
  exit 1
fi

chmod +x ./gradlew
./gradlew :app:assembleMercadopagoRelease --no-daemon

APK="$ROOT/app/build/outputs/apk/mercadopago/release/app-mercadopago-release.apk"
if [[ ! -f "$APK" ]]; then
  # Gradle às vezes usa outro nome; pega o primeiro release do flavor
  APK="$(find "$ROOT/app/build/outputs/apk/mercadopago/release" -name '*.apk' ! -name '*-unsigned.apk' | head -1)"
fi
if [[ -z "${APK}" || ! -f "$APK" ]]; then
  echo "APK não gerado" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
cp "$APK" "$OUT_DIR/PDV-MercadoPago.apk"
cp "$APK" "$OUT_DIR/PDV-MercadoPago-1.0.5-mp.apk"

SIZE_BYTES="$(wc -c < "$OUT_DIR/PDV-MercadoPago.apk" | tr -d '[:space:]')"
SIZE_MB="$(awk "BEGIN { printf \"%.1f\", ${SIZE_BYTES}/1048576 }")"

echo ""
echo "APK pronto para envio ao Mercado Pago (SmartApp / Point Smart):"
echo "  $OUT_DIR/PDV-MercadoPago.apk"
echo "  package: com.pdvcashless.mp"
echo "  tamanho: ${SIZE_MB} MB (limite loja: 50 MB)"
echo "  Assinatura: v1 + v2 (signingConfig release)"
echo ""
echo "Guia: apks/mercadopago/MERCADOPAGO_UPLOAD.md"
