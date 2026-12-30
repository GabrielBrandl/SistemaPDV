# Upload Cielo Store — PDV Cashless

## Credenciais de teste (colar exatamente no formulário)

| Campo | Valor |
|-------|--------|
| URL da API | `https://sistema-pdv.129-121-39-17.sslip.io/api/v1` |
| E-mail | `cert@pyrou.com.br` |
| Senha | `Homolog2026` |
| **Código da pulseira (UID NFC)** | `HOMOLOG01` |
| Alternativa UID | `04A3B2112233` |

Senha sem caracteres especiais. A pulseira **não precisa ser física**: no PDV o campo UID já vem preenchido com `HOMOLOG01` — basta tocar em **Ler pulseira**.

Endpoint validado: `POST /api/v1/comandas/nfc/tap` com `{"uid_nfc":"HOMOLOG01"}` → HTTP 201.

## APK atual

| Campo | Valor |
|-------|--------|
| Arquivo | `apks/PDV-Cielo.apk` |
| Package | `br.com.pyrou.sistemapdv.cielo` |
| versionName | `1.0.5` |
| versionCode | `6` |
| Assinatura | v1 + v2 |
| Nome | **PDV Cashless** |

## Fluxo esperado na certificação

1. Login com `cert@pyrou.com.br` / `Homolog2026`
2. Tela PDV: UID `HOMOLOG01` já preenchido → **Ler pulseira**
3. Adicionar item do cardápio → **PAGAR** → Débito/Crédito (Deep Link SoftPOS)

## Checklist antes de reenviar

1. Credenciais + **código pulseira `HOMOLOG01`** no formulário / anexo
2. URL da API com `/api/v1`
3. Upload do APK `1.0.5`
4. Nome do app: PDV Cashless
