# Upload Cielo Store — PDV Cashless

## Credenciais de teste (colar exatamente no formulário)

| Campo | Valor |
|-------|--------|
| URL da API | `https://pdv.pyrou.com.br/api/v1` |
| E-mail | `cert@pyrou.com.br` |
| Senha | `Homolog2026` |
| **Código da pulseira (UID NFC)** | `HOMOLOG01` |
| Alternativa UID | `04A3B2112233` |

Senha sem caracteres especiais. A pulseira **não precisa ser física**: no PDV o campo UID já vem preenchido com `HOMOLOG01` — basta tocar em **Cartão/Pulseira**. Ao entrar no PDV, o app abre a consulta de CPF; para seguir com a pulseira de teste, toque em **Voltar ao PDV**.

Endpoint validado: `POST /api/v1/comandas/nfc/tap` com `{"uid_nfc":"HOMOLOG01"}` → HTTP 201.

## APK atual

| Campo | Valor |
|-------|--------|
| Arquivo | `apks/cielo/PDV-Cielo.apk` |
| Package | `br.com.pyrou.sistemapdv.cielo` |
| versionName | `1.0.6` |
| versionCode | `7` |
| Assinatura | v1 + v2 |
| Nome | **PDV Cashless** |

## Fluxo esperado na certificação

1. Login com `cert@pyrou.com.br` / `Homolog2026`
2. Ao abrir o PDV, consulte o CPF. Se não existir, cadastre; se existir, faça check-in. Cartão/pulseira é opcional. Para a pulseira de teste, toque em **Voltar ao PDV**
3. Tela PDV: UID `HOMOLOG01` já preenchido → **Cartão/Pulseira**, ou **Venda avulsa**, **QR Code**, **CPF / Cliente**
4. Adicionar item do cardápio → **FECHAR E PAGAR** → Débito/Crédito (Deep Link SoftPOS)
5. Se a venda usou cartão/pulseira, depois de paga aparece **Liberar cartão / pulseira**

## Checklist antes de reenviar

1. Credenciais + **código pulseira `HOMOLOG01`** no formulário / anexo
2. URL da API com `/api/v1`
3. Upload do APK `1.0.6`
4. Nome do app: PDV Cashless
