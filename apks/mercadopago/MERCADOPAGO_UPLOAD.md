# Upload SmartApp — Mercado Pago Point (Mercado Livre)

Pacote para homologação e publicação na loja de aplicativos do **Point Smart**.  
Máquinas Point do Mercado Pago / conta Mercado Livre usam o mesmo fluxo **SmartApp**.

Docs oficiais:
- [Visão geral SmartApps](https://www.mercadopago.com.br/developers/pt/docs/smartapps/overview)
- [Publicar o SmartApp](https://www.mercadopago.com.br/developers/pt/docs/smartapps/deployment)

> **Não há upload self-serve.** Envie o APK ao representante / time de negócios do Mercado Pago.

---

## APK desta pasta

| Campo | Valor |
|-------|--------|
| Arquivo | `PDV-MercadoPago.apk` (cópia: `PDV-MercadoPago-1.0.5-mp.apk`) |
| Package | `com.pdvcashless.mp` |
| Flavor | `mercadopago` |
| versionName | `1.0.5-mp` |
| versionCode | `6` |
| Tamanho | ~5.1 MB |
| Nome | **PDV Cashless** |
| Assinatura | v1 + v2 (mesmo keystore das atualizações) |
| Limite | &lt; 50 MB |

Gerar / atualizar:

```bash
cd android
./scripts/build-mercadopago-release.sh
```

Saída: `apks/mercadopago/PDV-MercadoPago.apk`

---

## Dados da aplicação (portal Developers)

| Campo | Valor |
|-------|--------|
| N° da aplicação | `8251843103200300` |
| User ID (conta) | `3905685534` |
| Painel | [Suas integrações](https://www.mercadopago.com.br/developers/panel/app/8251843103200300) |

Credenciais (`Access Token`, `Public Key`, usuário de teste) ficam **só no backend / EasyPanel** — **não** embutir no APK nem neste arquivo.

Backend (EasyPanel):

```env
SOFTPOS_PROVIDER=mercadopago
PIX_PROVIDER=mercadopago
MERCADOPAGO_ACCESS_TOKEN=APP_USR-...
MERCADOPAGO_PUBLIC_KEY=APP_USR-...
MERCADOPAGO_TERMINAL_ID=NEWLAND_N950__SEU_SERIAL
```

Listar terminal:

```bash
curl -X GET "https://api.mercadopago.com/terminals/v1/list?limit=50&offset=0" \
  -H "Authorization: Bearer SEU_ACCESS_TOKEN"
```

---

## Credenciais de teste do PDV (certificação)

| Campo | Valor |
|-------|--------|
| URL da API | `https://sistema-pdv.129-121-39-17.sslip.io/api/v1` |
| E-mail | `cert@pyrou.com.br` |
| Senha | `Homolog2026` |
| Código da pulseira (UID NFC) | `HOMOLOG01` |
| Alternativa UID | `04A3B2112233` |

---

## O que enviar ao representante Mercado Pago

1. **APK** desta pasta (`PDV-MercadoPago.apk`, &lt; 50 MB)
2. **user_id** da conta MP (`3905685534`)
3. **Números de série** dos Point Smart que vão receber o app
4. Opcional: `store_id` / `pos_id` (loja e caixa)
5. N° da aplicação: `8251843103200300`
6. Este guia + URL da API + login de homologação

Após aprovação:
- **Mini App** → publicado na loja oficial do Point Smart  
- **Main App** → instalação manual pela equipe Mercado Pago nos seriais informados  

---

## Fluxo esperado na certificação

1. Contato comercial MP (programa SmartApp) — pré-requisito
2. Terminal **debug** + kit de desenvolvimento (fornecidos pelo MP)
3. Instalar `PDV-MercadoPago.apk`
4. Login `cert@pyrou.com.br` / `Homolog2026`
5. UID `HOMOLOG01` → Ler pulseira → produtos → **PAGAR** → Débito / Crédito / PIX
6. Cobrança via Order API Point (`type=point`) + retorno no app

Enquanto a loja não aprovar: use só a **API Point** com o terminal em modo PDV (sem instalar o APK).  
Guia operacional: `docs/INSTALACAO_MAQUININHA_MERCADOPAGO.md`

---

## Checklist antes de reenviar

- [ ] Contato com time de negócios Mercado Pago
- [ ] `versionName` maior que o último envio
- [ ] Mesmo keystore (v1 + v2)
- [ ] APK &lt; 50 MB
- [ ] Seriais dos terminais + `user_id` anexados
- [ ] Backend com token + `MERCADOPAGO_TERMINAL_ID`
- [ ] Não incluir Access Token neste pacote / e-mail público
