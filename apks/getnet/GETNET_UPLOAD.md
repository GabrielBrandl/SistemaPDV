# Upload Get Store — PDV Cashless (Getnet)

## Credenciais de teste

| Campo | Valor |
|-------|--------|
| URL da API | `https://pdv.pyrou.com.br/api/v1` |
| E-mail | `cert@pyrou.com.br` |
| Senha | `Homolog2026` |
| Cartão NFC de teste (UID) | `HOMOLOG01` |
| Alternativa UID | `04A3B2112233` |

No PDV o campo UID já vem com `HOMOLOG01`. Toque em **Cartão/Pulseira**. Também é possível **QR Code**, **CPF / Cliente** e **Venda avulsa**.

## APK

| Campo | Valor |
|-------|--------|
| Arquivo | `apks/getnet/PDV-Getnet.apk` |
| Package | `br.com.pyrou.sistemapdv.getnet` |
| Nome | **PDV Cashless** |
| Pagamento | Deep Link `getnet://pagamento/v3/payment` |

## Fluxo para o testador

1. Login
2. Identificar venda: cartão NFC, QR, CPF ou avulsa
3. Adicionar item → **FECHAR E PAGAR** → Débito, Crédito ou PIX no app Getnet
4. **Fale Conosco** no login e na tela do PDV
