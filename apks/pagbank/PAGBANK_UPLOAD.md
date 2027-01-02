# Upload PagBank — PDV Cashless

Pasta dos APKs da maquininha PagBank (SmartPOS / Moderninha).

## Gerar o APK

```bash
cd android
./gradlew :app:assemblePagbankRelease
```

Copie o arquivo gerado para esta pasta:

- Origem: `android/app/build/outputs/apk/pagbank/release/app-pagbank-release.apk`
- Destino: `apks/pagbank/PDV-PagBank.apk`

Package: `com.pdvcashless`  
Guia: `docs/INSTALACAO_MAQUININHA_PAGBANK.md`
