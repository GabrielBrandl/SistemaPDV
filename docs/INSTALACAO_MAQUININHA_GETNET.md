# Guia de instalação — Getnet Get Smart (NFC)

**SistemaPDV** na maquininha Get Smart via Deep Link `getnet://pagamento/v3/payment`.

Documentação oficial: [Portal Get Smart](https://getstore.getnet.com.br/docs/index.html) · [Pagamento v3](https://getstore.getnet.com.br/docs/integracao-pagamento/pagamento-deeplink/) · [Requisitos](https://getstore.getnet.com.br/docs/iniciando-integracao/requisitos-desenvolvimento/).

O PDV nesta maquininha identifica a venda por:

- **cartão NFC**
- **QR Code**
- **venda avulsa**
- **CPF do cliente**

---

## 1. O que este guia cobre

| Compatível | Observação |
|------------|------------|
| Get Smart com NFC (Sunmi P2/P3, DX8000, Landi P30, Newland S90, Positivo O400) | App nativo, sem WebView |
| Terminal **debug/mockup** | USB de debug não funciona em terminal de produção |

Fluxo:

1. App **PDV Cashless** (flavor `getnet`) na maquininha
2. Identifica cartão NFC, QR, CPF ou venda avulsa
3. Lança produtos
4. PIX / Débito / Crédito abre o app de pagamento Getnet
5. Getnet devolve NSU / resultado
6. PDV confirma no backend

---

## 2. Pré-requisitos

1. Conta no [Portal do Desenvolvedor Get Store](https://getstore.getnet.com.br/)
2. Terminal Get Smart com NFC (de preferência versão debug)
3. Backend PDV no ar (HTTPS)
4. **SDK de Hardware** baixado em Downloads:
   - `libposdigital-*-release.aar` → copiar para `android/app/libs/`
   - No terminal já devem existir o serviço PosDigital e o app Pagamento / Rebatedor (homologação)

Sem o AAR o APK ainda gera, mas a leitura NFC na Get Smart deve usar o SDK Mifare para a certificação.

---

## 3. Backend

O APK envia `provider=getnet`. No servidor:

```env
SOFTPOS_PROVIDER=getnet
PIX_PROVIDER=getnet
```

PIX na Getnet **só** pelo deeplink v3. O PDV não gera QR PIX de outro provedor nessa maquininha.

O backend Cielo em produção pode continuar com `SOFTPOS_PROVIDER=cielo`: cada APK manda o próprio `provider`.

---

## 4. Gerar o APK

**Package ID (cadastrar na Get Store):** `br.com.pyrou.sistemapdv.getnet`  
**Arquivo:** `apks/getnet/PDV-Getnet.apk`

```bash
cp android/keystore.properties.example android/keystore.properties
# preencha as senhas do keystore (v1 + v2)
# copie o AAR:
#   android/app/libs/libposdigital-XXXX-release.aar
cd android
chmod +x ./scripts/build-getnet-release.sh
./scripts/build-getnet-release.sh
```

Ou:

```bash
./gradlew :app:assembleGetnetRelease
```

---

## 5. Instalar no terminal

1. Wi-Fi no terminal
2. Instale o APK (ADB no terminal debug, ou Get Store após certificação)
3. Abra **PDV Cashless**
4. URL da API: `https://pdv.pyrou.com.br/api/v1`
5. Login do operador
6. Teste:
   - aproximar **cartão NFC**
   - **QR Code**
   - **CPF / Cliente**
   - **Venda avulsa**
   - **FECHAR E PAGAR** → Débito / Crédito / PIX

Homologação de UI: o campo UID já vem com `HOMOLOG01` — toque em **Cartão/Pulseira**.

Para pagamento simulado no terminal de desenvolvimento, instale o **Rebatedor** da Getnet.

---

## 6. Certificação Get Store

Envie:

- APK release assinado
- fluxos de tela (login, NFC, QR, CPF, avulsa, pagamento, saída, Fale Conosco)
- credenciais de teste e URL da API
- cartões NFC de teste (a Getnet pede as tags Mifare por e-mail)

Checklist já no flavor `getnet`:

- [x] App nativo (sem WebView)
- [x] Deep Link pagamento v3 + `callerId`
- [x] PIX só pelo deeplink v3
- [x] Consulta Status se o PIX ficar pendente
- [x] Fale Conosco no login e no PDV
- [x] `<queries>` do serviço PosDigital
- [x] Sem integração Cielo / PagBank / Mercado Pago neste APK
- [x] Assinatura v1 + v2
- [ ] `libposdigital.aar` no build
- [ ] Teste NFC no terminal debug com o cartão real do evento
- [ ] Serial do terminal lido pela API Getnet (quando o AAR estiver no APK)

---

## 7. Problemas comuns

| Problema | Solução |
|----------|---------|
| App de pagamento não abre | Instale Pagamento Getnet ou o Rebatedor; o flavor declara o scheme `getnet://` |
| Cartão NFC não lê | Inclua o AAR, reinstale o APK e confirme o serviço PosDigital no terminal |
| UID diferente do cadastro | Cadastre o cartão **nesta** maquininha; o UID é gravado em maiúsculas, sem `:` |
| PIX recusado na loja | Não use QR PIX de outro banco/adquirente; só `paymentType=pix` no v3 |
| Sem retorno após pagar | O retorno vem em `onActivityResult`; não mate o PDV durante o pagamento |
