# Auditoria de Segurança — Sistema PDV Cashless

**Data:** 31 de dezembro de 2026  
**Escopo:** código-fonte local, configuração Docker/EasyPanel e exposição pública observada em modo somente leitura.  
**Ambiente de produção identificado:** `https://pdv.pyrou.com.br` (EasyPanel, projeto `apps-pyrou`, serviço compose `sistema-pdv`).  
**Classificação:** CRÍTICO / ALTO / MÉDIO / BAIXO / INFORMATIVO  
**Referências:** OWASP Top 10 2021, OWASP API Security Top 10 2023, CWE.

> Esta etapa foi somente diagnóstico. Nenhum arquivo de aplicação, dado, container, firewall ou configuração da VPS foi alterado. Credenciais não são reproduzidas neste relatório.

---

## 1. Resumo executivo

O Sistema PDV Cashless é um SaaS multi-tenant (bares/eventos) com API NestJS, painel React, app Android para SmartPOS e PostgreSQL em Docker Compose no EasyPanel.

A auditoria encontrou **falhas críticas já exploráveis em produção**, principalmente:

1. Contas de demonstração do seed (incluindo Super Admin) autenticam com sucesso em produção.
2. Pagamentos de comanda podem ser marcados como pagos pelo cliente da API, sem confirmação do adquirente/PIX.
3. Um administrador de tenant pode criar ou promover usuário para `platform_admin`.
4. Não há backup agendado do volume PostgreSQL do PDV.
5. Segredos padrão fracos permanecem no compose de produção como fallback (`JWT_SECRET`, senha do banco).

Há também falhas altas de autorização (BOLA/IDOR), ausência de rate limiting, CORS refletindo qualquer origem, tokens em `localStorage`, headers de segurança ausentes e dependências com CVEs.

**Risco geral atual: CRÍTICO.** Correção deve começar por contas seed, fluxo financeiro e privilégios, com autorização expressa antes de qualquer mudança.

| Severidade | Quantidade |
|---|---|
| CRÍTICO | 8 |
| ALTO | 16 |
| MÉDIO | 14 |
| BAIXO | 8 |
| INFORMATIVO | 7 |

---

## 2. Arquitetura identificada

```
Internet
  ├─ HTTPS pdv.pyrou.com.br  → Traefik (EasyPanel) → nginx (web:80)
  │                              └─ /api/* → backend NestJS :3000
  ├─ HTTPS sistema-pdv.9nb5f0.easypanel.host (mesmo destino)
  ├─ HTTP :3000 no IP público → painel EasyPanel
  └─ SSH :22 OpenSSH 9.6 (Ubuntu)

Compose sistema-pdv
  ├─ web (nginx 1.27)     exposto via domínio, porta 80 interna
  ├─ backend (Node 20)    porta 3000 interna
  └─ postgres:16-alpine   volume pdv_pgdata (sem porta pública no compose prod)

Clientes
  ├─ web-admin (React/Vite)
  └─ Android SmartPOS (Cielo, Getnet, PagBank, Mercado Pago, demo)
```

Isolamento de dados: `tenant_id` no JWT. Super admin pode enviar `X-Tenant-Id`.

Papéis: `platform_admin` / `super_admin`, `tenant_admin` / `admin`, `supervisor`, `cashier`, `bartender` / `operator`, `exit`.

Não há Redis no compose de produção. Uploads de arquivos não foram encontrados no backend.

---

## 3. Tecnologias utilizadas

| Camada | Tecnologia |
|---|---|
| API | NestJS 11, TypeORM 0.3.20, Passport JWT, bcrypt, class-validator |
| Painel | React 19, Vite, Zustand, Axios, React Router |
| Banco | PostgreSQL 16 (prod), SQLite local |
| Proxy | Traefik (EasyPanel) + nginx no container web |
| Mobile | Kotlin, flavors por adquirente |
| Fiscal | Focus NFe (token por tenant) |
| Hospedagem | VPS + EasyPanel + Docker 28.0.4 |
| SO observado | Ubuntu (banner OpenSSH 9.6p1 Ubuntu-3ubuntu13.20) |

---

## 4. Inventário de superfície

### 4.1 Endpoints públicos (sem JWT)

| Método | Rota | Observação |
|---|---|---|
| GET | `/api/v1/health` | Expõe nome do serviço |
| POST | `/api/v1/auth/login` | Sem rate limit |
| POST | `/api/v1/auth/refresh` | Sem rate limit |
| POST | `/api/v1/auth/logout` | Revoga refresh |
| POST | `/api/v1/auth/pin` | PIN 4–6 dígitos, sem rate limit |
| POST | `/api/v1/tenants/onboard` | Cria tenant + admin |
| POST | `/api/v1/leads` | Captação de leads |
| GET | `/api/v1/plans` | Catálogo público |
| GET | `/api/v1/platform/plans` | Catálogo público |

### 4.2 Endpoints autenticados só com JWT (sem checagem de permissão)

`/comandas/*`, `/orders/*`, `/pdv/*`, `/reports/*`, `/sync/*`, `/tenants/me`, branding.

Isso permite que um usuário `exit` ou `cashier` chame APIs de venda, pagamento, relatório e sincronização, mesmo que a UI esconda essas telas.

### 4.3 Demais módulos

Auth, users, tenants, platform, customers, cards, payments, cash, products, categories, promotions, printers, fiscal, integrations, kds, audit, admin, exit, events.

---

## 5. Vulnerabilidades encontradas

### CRÍTICO

#### PDV-C01 — Contas de seed ativas em produção
- **OWASP:** A07 Identification and Authentication Failures / API2 Broken Authentication  
- **CWE:** CWE-798, CWE-1392  
- **Evidência:** login em `https://pdv.pyrou.com.br/api/v1/auth/login` retornou HTTP 201 para as contas de seed do Super Admin, admin do tenant, operador, caixa e saída. Os tenants `bar-demo` e `malhadeira-peixaria` existem em produção.  
- **Arquivos:** `backend/src/database/seed.service.ts`, `README.md`  
- **Impacto:** comprometimento total da plataforma (Super Admin), leitura de dados de clientes, operação financeira e alteração de tenants.  
- **Solução:** desativar/rotacionar imediatamente essas contas; remover senhas do seed e da documentação; impedir seed em `NODE_ENV=production`; forçar troca de senha.  
- **Prioridade:** imediata.

#### PDV-C02 — Confirmação de pagamento controlada pelo cliente
- **OWASP:** A04 Insecure Design / API6 Unrestricted Access to Sensitive Business Flows  
- **CWE:** CWE-602, CWE-345, CWE-841  
- **Evidência:** `POST /comandas/:id/pay` grava `PaymentStatus.CONFIRMED` com `forma` e `valor` enviados pelo cliente (`pix`, `credito`, `debito`, `cortesia`, `dinheiro`). `POST /payments/:id/confirm` aprova PIX sem webhook do PSP; a exigência de `softpos_transaction_id` vale só para cartão quando o provider não é `demo`. A UI chama confirm com body vazio.  
- **Arquivos:** `backend/src/comandas/comandas.service.ts` (`pay`), `backend/src/payments/payments.service.ts` (`confirm`), `web-admin/src/pages/PosPage.tsx`  
- **Impacto:** fraude — comanda marcada como paga sem dinheiro/PIX/cartão reais; estoque/caixa divergentes; NFC-e indevida.  
- **Solução:** confirmar PIX/cartão somente por webhook assinado ou consulta ao PSP; dinheiro só com caixa aberto e operador autorizado; cortesia só com permissão de supervisor; idempotência por chave única.  
- **Prioridade:** imediata.

#### PDV-C03 — Escalonamento para platform_admin
- **OWASP:** A01 Broken Access Control / API5 Broken Function Level Authorization  
- **CWE:** CWE-269, CWE-285  
- **Evidência:** `UsersService.create` bloqueia só `super_admin`. `UserRole` inclui `platform_admin`. `update` também só bloqueia `super_admin`. Admin de tenant pode criar/promover usuário da plataforma.  
- **Arquivos:** `backend/src/users/users.service.ts`, `backend/src/users/dto/create-user.dto.ts`, `backend/src/database/entities/user.entity.ts`  
- **Impacto:** um tenant comprometido assume a plataforma inteira.  
- **Solução:** whitelist de papéis atribuíveis por tenant; `platform_admin` só pelo fluxo de plataforma; invalidar sessões ao mudar papel.  
- **Prioridade:** imediata.

#### PDV-C04 — Fallbacks de segredo fraco no compose e no código
- **OWASP:** A02 Cryptographic Failures / A05 Security Misconfiguration  
- **CWE:** CWE-321, CWE-798  
- **Evidência:** `docker-compose.prod.yml` usa `JWT_SECRET:-change_me` e `DB_PASSWORD:-pdv_secret`. `AuthModule` e `JwtStrategy` usam default `pdv_dev_secret`. O valor efetivo no EasyPanel está redigido e não pôde ser lido.  
- **Arquivos:** `docker-compose.prod.yml`, `backend/src/auth/auth.module.ts`, `backend/src/auth/jwt.strategy.ts`, `backend/.env.example`  
- **Impacto:** se o fallback estiver ativo, qualquer pessoa forja JWT de Super Admin.  
- **Solução:** falhar o boot se `JWT_SECRET`/`DB_PASSWORD` estiverem ausentes ou iguais aos defaults; rotacionar segredos; nunca commitar defaults de produção.  
- **Prioridade:** imediata (verificar valor atual no EasyPanel, sem expor).

#### PDV-C05 — Desconto livre no fechamento da comanda
- **OWASP:** A04 Insecure Design  
- **CWE:** CWE-602, CWE-840  
- **Evidência:** `CloseComandaDto.desconto` aceita qualquer número `>= 0`. `close()` aplica `comanda.desconto = dto.desconto` e recalcula total, sem teto, percentual máximo, papel ou auditoria. Qualquer JWT autenticado no tenant pode chamar o endpoint.  
- **Arquivos:** `backend/src/comandas/dto/comanda.dto.ts`, `backend/src/comandas/comandas.service.ts`, `backend/src/comandas/comandas.controller.ts`  
- **Impacto:** zerar ou reduzir venda; prejuízo direto.  
- **Solução:** desconto só no backend, com permissão `refund.approve` ou admin, limite por tenant, motivo e log de auditoria.  
- **Prioridade:** imediata.

#### PDV-C06 — Sem backup do banco do PDV
- **OWASP:** A05 Security Misconfiguration  
- **CWE:** CWE-778 (detecção), ausência de recuperação  
- **Evidência:** EasyPanel `listVolumeBackups` para `apps-pyrou/sistema-pdv` retornou lista vazia. O Postgres do PDV vive no volume `pdv_pgdata` do compose, não como serviço de banco gerenciado.  
- **Impacto:** perda irreversível de vendas, caixa, CPF e NFC-e após falha de disco, ransomware ou erro operacional.  
- **Solução:** backup automático diário do volume/Postgres, retenção, cópia fora da VPS, teste de restauração em ambiente isolado.  
- **Prioridade:** imediata.

#### PDV-C07 — Autorização financeira só na UI
- **OWASP:** API5 / A01  
- **CWE:** CWE-602, CWE-285  
- **Evidência:** `ComandasController`, `OrdersController`, `PdvController` e `ReportsController` usam apenas `JwtAuthGuard`. Produção confirmou que usuário `exit` acessa `GET /comandas/open` e `GET /reports/sales` (HTTP 200).  
- **Arquivos:** `backend/src/comandas/comandas.controller.ts`, `orders.controller.ts`, `pdv.controller.ts`, `reports.controller.ts`  
- **Impacto:** perfil de porta cancela, paga, altera itens e lê faturamento.  
- **Solução:** `PermissionsGuard` em todas as rotas; negar por padrão.  
- **Prioridade:** imediata.

#### PDV-C08 — Movimentação de caixa sem isolamento de tenant (BOLA)
- **OWASP:** API1 Broken Object Level Authorization  
- **CWE:** CWE-639  
- **Evidência:** `CashController.addMovement` faz `void tenantId` e chama `cashService.addMovement(id, ...)`. O serviço busca a sessão só por `id`, sem `tenantId`. `tipo` é string livre; `valor` não exige `Min(0.01)`.  
- **Arquivos:** `backend/src/cash/cash.controller.ts`, `backend/src/cash/cash.service.ts`  
- **Impacto:** com UUID de sessão de outro tenant, é possível lançar sangria/suprimento cruzado. Mesmo no próprio tenant, o caixa pode ser adulterado.  
- **Solução:** filtrar sessão por `tenantId`; restringir tipos permitidos ao operador; validar valor; auditar.  
- **Prioridade:** imediata.

---

### ALTO

#### PDV-A01 — Sem rate limiting nem bloqueio de força bruta
- **CWE-307** · login, refresh, PIN e onboard ilimitados. PIN de 4 dígitos em `POST /auth/pin` percorre todos os usuários do tenant.  
- **Arquivos:** `backend/src/auth/auth.controller.ts`, `auth.service.ts`, `main.ts`  
- **Solução:** throttling por IP+conta, lockout progressivo, CAPTCHA no onboard, PIN com atraso e limite.

#### PDV-A02 — CORS reflete qualquer origem com credentials
- **CWE-942** · `origin: true` e `credentials: true`. Produção respondeu `Access-Control-Allow-Origin: https://evil.example`.  
- **Arquivo:** `backend/src/main.ts`  
- **Solução:** allowlist (`https://pdv.pyrou.com.br` e hosts EasyPanel necessários).

#### PDV-A03 — JWT e refresh token em localStorage
- **CWE-922** · Zustand persist `pdv-auth` + `pdv_token`. XSS ou extensão maliciosa rouba sessão de 14 dias. Sem cookies HttpOnly/Secure/SameSite.  
- **Arquivos:** `web-admin/src/store/auth.ts`, `web-admin/src/services/api.ts`  
- **Solução:** refresh em cookie HttpOnly Secure SameSite=Strict; access token curto em memória; CSP.

#### PDV-A04 — JWT não revalida usuário ativo nem tenant suspenso
- **CWE-613** · `JwtStrategy.validate` confia só no payload. Usuário desativado continua até expirar o access token. Mudança de senha/papel não revoga refresh.  
- **Arquivos:** `jwt.strategy.ts`, `users.service.ts`  
- **Solução:** carregar usuário no banco a cada request; revogar refresh ao desativar, trocar senha ou papel.

#### PDV-A05 — Qualquer autenticado pode definir PIN de outro usuário
- **CWE-639** · `POST /auth/pin/set` aceita `user_id` arbitrário, sem checar tenant nem papel.  
- **Arquivo:** `backend/src/auth/auth.controller.ts`  
- **Solução:** só o próprio usuário ou admin do mesmo tenant.

#### PDV-A06 — Rollback de reserva sem tenant
- **API1 / CWE-639** · `POST /cards/reserves/:id/rollback` chama `rollback(id)` sem `tenantId`.  
- **Arquivos:** `cards.controller.ts`, `cards.service.ts`  
- **Solução:** join reserva → cartão → tenant.

#### PDV-A07 — Token Focus NFe devolvido nas APIs de tenant
- **CWE-200** · `GET /tenants` e `GET /tenants/:id` retornam a entidade crua, inclusive `focusNfeToken` e `notasInternas`. Em produção a chave existe na resposta; o valor atual estava vazio nos dois tenants. `GET /tenants/me` sanitiza; as outras rotas não. `platform.listCompanies` espalha `...t`.  
- **Arquivos:** `tenants.controller.ts`, `tenants.service.ts`, `platform.service.ts`  
- **Solução:** sempre usar `sanitizeTenant`; criptografar token em repouso.

#### PDV-A08 — Bartender pode alterar preço de produto
- **CWE-285** · `ROLE_PERMISSIONS.bartender` inclui `products.manage`.  
- **Arquivo:** `backend/src/shared/permissions.ts`  
- **Solução:** preço/estoque só admin/supervisor; bartender só vende.

#### PDV-A09 — SSRF via impressoras e webhooks
- **CWE-918** · backend abre TCP para `host:port` informado pelo admin; webhook `fetch(integration.webhookUrl)` sem bloquear IPs privados/metadata.  
- **Arquivos:** `printers.service.ts`, `integrations.service.ts`  
- **Solução:** allowlist de redes da loja; bloquear link-local, localhost e metadata; timeout já existe nas impressoras.

#### PDV-A10 — TypeORM synchronize ligado por padrão
- **CWE-16** · `TYPEORM_SYNC` default `'true'` inclusive em produção.  
- **Arquivo:** `backend/src/app.module.ts`  
- **Solução:** `false` em produção; migrations versionadas.

#### PDV-A11 — Headers de segurança ausentes e fingerprint
- Produção: sem HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy. `X-Powered-By: Express` e `Server: nginx/1.27.5`. HTTP redireciona para HTTPS (positivo).  
- **Arquivos:** `web-admin/nginx.conf`, `backend/src/main.ts`  
- **Solução:** Helmet + headers no nginx/Traefik; ocultar versões.

#### PDV-A12 — Painel EasyPanel em HTTP na porta 3000 pública
- Porta 3000 do IP da VPS responde o painel EasyPanel em HTTP. HTTPS existe em `easypanel.pyrou.com.br`. 2FA do único admin EasyPanel está ativo (positivo).  
- **Solução:** firewall só 22 (restrito), 80, 443; não publicar 3000; SSH por chave, sem senha.

#### PDV-A13 — Superfície administrativa da mesma VPS
- Postgres `crm-app/pyroudb` com `exposedPort: 5432` (probe atual: filtrado). pgWeb/dbGate com domínio EasyPanel (probe: 403). pgAdmin com domínio (probe: 404). MinIO em `s3.pyrou.com.br` / `imagens.pyrou.com.br`. A VPS é compartilhada com outros sistemas.  
- **Solução:** não expor bancos; MFA e IP allowlist em painéis; segmentar o PDV.

#### PDV-A14 — Segredos Cielo e keystore locais com permissão ampla
- `android/keystore.properties` contém senhas de keystore e credenciais Cielo (não versionado). Permissão `0644`. `android/app/pdv-cielo.jks` presente no disco, ignorado pelo Git. Token Cielo vai para `BuildConfig` do APK (extraível).  
- **Solução:** permissão `0600`; não deixar JKS em pasta compartilhada; rotacionar se o APK vazou; preferir credencial no dispositivo/homologação, não em repositório de build aberto.

#### PDV-A15 — Dependências com CVEs (não atualizar nesta etapa)
- Backend `npm audit --omit=dev`: 3 critical, 11 high (inclui `typeorm@0.3.20` com advisory de SQL injection, `proxy-addr`, `tar`, `multer`, `body-parser`).  
- Web: 5 high (`axios`, `react-router`, `react-router-dom`, `follow-redirects`, `es-toolkit`).  
- **Solução:** planejar upgrade após testes; TypeORM ≥ 0.3.26.

#### PDV-A16 — Confirmação de pagamento sem idempotência forte e sem transação
- `comandas.pay` lê pagamentos, depois grava novos, sem lock/unique em `referencia_externa`. Duas requisições paralelas podem duplicar. Recarga em dinheiro aprova intent internamente.  
- **Solução:** transação + lock pessimista na comanda; unique `(comanda_id, referencia_externa)`; chave de idempotência.

---

### MÉDIO

| ID | Título | Local | CWE |
|---|---|---|---|
| PDV-M01 | Política de senha fraca (mín. 4 no login, 6 no cadastro) | `login.dto.ts`, `create-user.dto.ts` | CWE-521 |
| PDV-M02 | Sem recuperação de senha / 2FA no PDV | auth | CWE-308 |
| PDV-M03 | Onboard público sem CAPTCHA nem verificação de e-mail | `tenants.controller.ts` | CWE-770 |
| PDV-M04 | Integrações devolvem `apiKey` e `webhookSecret` em claro | `integrations.service.ts` | CWE-312 |
| PDV-M05 | DANFE HTML concatena nome de produto sem escape | `fiscal.service.ts` `getDanfeHtml` | CWE-79 |
| PDV-M06 | CPF/telefone completos em listagens | `customers.service.ts` | LGPD |
| PDV-M07 | Sem exclusão/anonimização LGPD | customers | LGPD art. 18 |
| PDV-M08 | Auditoria incompleta (sem falha de login, pagamento, cancelamento, alteração de usuário/preço) | `audit.service.ts` | CWE-778 |
| PDV-M09 | Seed registra senhas em log | `seed.service.ts` | CWE-532 |
| PDV-M10 | `DB_SSL` com `rejectUnauthorized: false` | `app.module.ts` | CWE-295 |
| PDV-M11 | Postgres/Redis de desenvolvimento publicados em `docker-compose.yml` | compose local | CWE-668 |
| PDV-M12 | Fallback Supabase para chave publishable/anon; policy RLS `using (true)` | `supabase-customers.service.ts`, `supabase/schema.sql` | CWE-863 |
| PDV-M13 | Abertura de sessão PDV aceita `operador_id` do cliente | `pdv.service.ts` | CWE-639 |
| PDV-M14 | Estorno de pulseira sem PIN de supervisor, apesar do parâmetro existir | `cards.service.ts` `refund` | CWE-285 |

---

### BAIXO

| ID | Título | Local |
|---|---|---|
| PDV-B01 | Health público identifica o serviço | `health.controller.ts` |
| PDV-B02 | `X-Forwarded-For` confiado sem lista de proxies | `auth.controller.ts` |
| PDV-B03 | Refresh 14 dias sem binding de dispositivo | auth |
| PDV-B04 | Token de sessão da pulseira exibido na tela de cadastro | `CadastroPage.tsx` |
| PDV-B05 | Android guarda JWT em SharedPreferences sem EncryptedSharedPreferences | `SessionStore.kt` |
| PDV-B06 | Dockerfile usa `npm install` em vez de `npm ci` | Dockerfiles |
| PDV-B07 | `www.pdv.pyrou.com.br` cadastrado no EasyPanel sem DNS | EasyPanel domains |
| PDV-B08 | Compose de produção sem limites de CPU/memória | `docker-compose.prod.yml` |

---

### INFORMATIVO

| ID | Título |
|---|---|
| PDV-I01 | Não há upload de arquivos no backend — superfície de path traversal/upload reduzida |
| PDV-I02 | ValidationPipe com whitelist e forbidNonWhitelisted está ativo |
| PDV-I03 | Refresh token é armazenado só como hash SHA-256 |
| PDV-I04 | Consultas TypeORM usam parâmetros; não foi encontrado SQL concatenado com input |
| PDV-I05 | `.env` e keystore não estão no Git; histórico não mostrou esses arquivos |
| PDV-I06 | Scans de imagem EasyPanel nunca foram executados |
| PDV-I07 | Agregação de logs EasyPanel retornou `null` (não configurada) |

---

## 6. Autenticação e sessões

| Controle | Estado |
|---|---|
| Hash bcrypt (custo 10) | Presente |
| JWT access ~15m (compose) | Presente |
| Refresh opaco + hash + rotação | Presente |
| Logout revoga refresh | Presente |
| Cookies Secure/HttpOnly/SameSite | Ausente (Bearer + localStorage) |
| Rate limit / lockout | Ausente |
| 2FA usuários PDV | Ausente |
| Recuperação de senha | Ausente |
| Revalidação de usuário no JWT | Ausente |
| Invalidação ao trocar senha | Ausente |

O painel EasyPanel tem 2FA no administrador. Isso não cobre o PDV.

---

## 7. Autorização

Pontos positivos: vários módulos usam `PermissionsGuard`; `requireTenantId` impede tenant comum de trocar `X-Tenant-Id`; update de tenant impede não-plataforma de mudar plano/status.

Falhas: rotas só com JWT; bartender com `products.manage`; criação de `platform_admin`; PIN de terceiros; BOLA em caixa e rollback; frontend `ProtectedRoute` não substitui o backend (e o backend confirma o bypass).

---

## 8. Segurança financeira

| Controle | Estado |
|---|---|
| Preço do item vem do catálogo/promoção no backend | Sim, no lançamento |
| Cliente pode alterar preço unitário no item | Não no DTO de item |
| Desconto no fechamento | Cliente envia valor livre |
| Pagamento PIX/cartão verificado no PSP | Não no fluxo atual de confirm/pay |
| Pagamento duplicado / corrida | Sem lock |
| Idempotência | Parcial (confirm já aprovado retorna; pay concorrente não) |
| Troco | Não calculado no backend |
| Caixa aberto obrigatório | Só se `event.exigeCaixaAberto`; seed demo deixa `false` |
| Sangria/suprimento | Endpoint existe, validação fraca, BOLA |
| Cancelar comanda paga | Bloqueado |
| Alterar venda finalizada | Reabrir bloqueado se já houve pagamento parcial |
| Estorno de pulseira | Permissão `refund.approve`; sem PIN supervisor |

Cálculos de item usam preço do produto no servidor. O risco está na **liquidação** e no **desconto**, não no preço unitário do lançamento.

---

## 9. Banco de dados

- Isolamento por `tenant_id` na maior parte dos `findOne`. Exceções: cash movement, rollback de reserva.  
- `synchronize: true` por padrão.  
- Token Focus e chaves de integração em texto no banco.  
- CPF, telefone, nascimento em `customers`.  
- SQLite local `backend/pdv.sqlite` existe, ignorado pelo Git, tamanho 0 no momento da auditoria.  
- Credenciais de produção do Postgres do PDV: redigidas no EasyPanel; compose tem fallback conhecido.  
- Porta 5432 do IP público: filtrada no probe. O outro Postgres (`pyroudb`) está configurado como exposto na 5432.

---

## 10. VPS e EasyPanel (somente leitura)

| Item | Observação |
|---|---|
| IP público | Obtido via EasyPanel |
| Portas abertas | 22, 80, 443, 3000 |
| Portas filtradas | 3001, 5432, 6379, 8080, 9000, 9001, 9443 |
| SSH | OpenSSH 9.6 Ubuntu; política de senha/root não verificável sem SSH |
| Docker | 28.0.4 |
| HTTPS PDV | Let's Encrypt em `pdv.pyrou.com.br`; HTTP→HTTPS 308 |
| EasyPanel users | 1 admin, 2FA ativo |
| Firewall ufw/nftables | Não inspecionado (exigiria SSH; fora do modo somente API) |
| Backups PDV | Nenhum agendamento |
| Logs Loki | Não configurados |
| Image scan | Nenhum scan executado |
| Redis PDV | Não usado em produção |

Recomendações de infra (não aplicadas): fechar 3000; restringir 22; backups; headers no Traefik; limites de recurso; scan de imagens; não expor bancos.

---

## 11. Uploads e arquivos

Não há endpoint de upload. Certificados PEM de upload da Cielo estão versionados em `apks/cielo/` (certificado público de upload, não a chave privada). APKs locais existem e estão no `.gitignore`. `apks.zip` está untracked.

---

## 12. Logs e auditoria

Registrado hoje: login, set PIN, abertura/fechamento de caixa, recarga, estorno/bloqueio de cartão, eventos, leads.

Não registrado: falha de login, logout, pagamento, cancelamento de comanda, desconto, alteração de usuário/papel, alteração de preço, sangria via `addMovement` (o serviço de movimento não chama audit), estoque.

Há IP e user-agent no login. Seed imprime senhas. Não foi visto token JWT em código de log.

---

## 13. LGPD

- Consentimento exigido no cadastro de cliente.  
- Páginas `/privacidade` e `/termos` existem.  
- CPF, telefone e nascimento armazenados e devolvidos inteiros.  
- Sem rotina de exclusão, portabilidade ou retenção.  
- Lookup por CPF permite enumeração autenticada.  
- Sem DPA técnico com subprocessadores (Supabase, Focus, adquirentes) no código.  
- Dados de colaboradores: e-mail, nome, telefone, papel.

---

## 14. Mapa OWASP

| OWASP Top 10 | Achados |
|---|---|
| A01 Broken Access Control | C03, C07, C08, A05, A06, A08 |
| A02 Cryptographic Failures | C04, A03, A07, A14 |
| A03 Injection | A15 (TypeORM advisory); DANFE XSS M05 |
| A04 Insecure Design | C02, C05, A16 |
| A05 Security Misconfiguration | C06, A02, A10, A11, A12 |
| A07 Auth Failures | C01, A01, A04, M01, M02 |
| A08 Software/Data Integrity | sync marca processado sem aplicar |
| A09 Logging Failures | M08, M09, I07 |
| A10 SSRF | A09 |

| OWASP API Top 10 | Achados |
|---|---|
| API1 BOLA | C08, A06 |
| API2 Broken Auth | C01, A01, A03, A04 |
| API3 Broken Object Property | A07, desconto/pagamento no body |
| API4 Resource Consumption | A01, M03 |
| API5 BFLA | C03, C07 |
| API6 Business Flows | C02, C05 |
| API7 SSRF | A09 |
| API8 Misconfiguration | A02, A10, A11 |
| API9 Inventory | hosts EasyPanel extras, seed |
| API10 Unsafe consumption | confirm sem PSP |

---

## 15. Plano de correção (não executar sem autorização)

### Fase 0 — contenção (horas)
1. Desativar contas seed em produção e rotacionar senhas reais.  
2. Confirmar no EasyPanel se `JWT_SECRET` e `DB_PASSWORD` são fortes; rotacionar se houver dúvida. Invalidar refresh tokens.  
3. Bloquear temporariamente `POST /comandas/:id/pay` para formas eletrônicas até o confirm passar a exigir PSP — ou aceitar só dinheiro com caixa.  
4. Impedir atribuição de `platform_admin`.  
5. Agendar backup do volume `pdv_pgdata`.

**Arquivos:** seed, users.service, comandas.service, payments.service, compose/env EasyPanel.  
**Risco da mudança:** operadores demo param de entrar; tenants reais precisam de contas próprias.  
**Rollback:** reativar contas só em homologação, nunca em produção.  
**Testes:** login seed deve falhar; pay PIX sem PSP deve falhar; criar `platform_admin` como admin de tenant deve retornar 403.

### Fase 1 — autorização e sessão (dias)
PermissionsGuard em comandas/orders/pdv/reports/sync; BOLA caixa/rollback; PIN set; CORS allowlist; Helmet; rate limit; JWT revalida usuário; sanitizar tenant; tirar `products.manage` do bartender.

**Risco:** POS web/Android pode quebrar se algum papel dependia de rota hoje aberta. Mapear papéis reais antes.  
**Rollback:** feature flag por guard.  
**Testes:** matriz papel × endpoint; IDOR cruzado entre os dois tenants de produção em homologação.

### Fase 2 — financeiro (dias)
Webhook PIX; SoftPOS só com id da adquirente; transação/lock; idempotência; desconto com alçada; caixa obrigatório em dinheiro; auditoria de pagamento/cancelamento/desconto; cálculo de troco no backend.

**Risco:** fluxo de caixa atual (operador confirma PIX na mão) deixa de funcionar — precisa de PSP real.  
**Rollback:** voltar confirm manual só em homologação com `PIX_PROVIDER=demo`.  
**Testes:** duplo clique, webhook repetido, valor divergente, desconto acima do limite.

### Fase 3 — plataforma e LGPD (semana)
Backups offsite + restore test; fechar porta 3000; TypeORM sync off + migrations; upgrade de dependências; mascarar CPF; retenção; CSP; cookies HttpOnly; criptografar tokens fiscais.

**Risco:** upgrade Nest/TypeORM/React Router.  
**Rollback:** imagem Docker anterior no EasyPanel.  
**Testes:** restore de backup em banco descartável; `npm audit`; regressão POS.

---

## 16. Testes necessários

1. Login com contas seed em produção deve falhar após contenção.  
2. Matriz de autorização: exit/cashier/bartender/admin/super em cada rota.  
3. BOLA: tenant A não lê/altera caixa, reserva, comanda do tenant B.  
4. Pay/confirm sem prova de PSP.  
5. Corrida de dois `pay` simultâneos.  
6. Desconto 100% por operador.  
7. Força bruta de login/PIN.  
8. CORS com origem estranha.  
9. Headers HTTPS.  
10. Restore de backup.  
11. TypeORM não sincroniza schema em produção.  
12. GET tenant não devolve token fiscal.

---

## 17. Limitações desta auditoria

- Variáveis de ambiente do EasyPanel permaneceram redigidas; não foi possível afirmar o valor atual de `JWT_SECRET`.  
- Firewall, usuários Linux, root SSH e fail2ban não foram lidos (sem sessão SSH).  
- Logs Loki do compose falharam na consulta.  
- Não houve teste destrutivo, exploit de fraude em produção, nem alteração de dados.  
- A última bateria autenticada extra (providers/caixa) foi interrompida pelo controle de segurança da ferramenta; evidências anteriores de login seed, CORS, headers, tenants e bypass de papel `exit` já tinham sido obtidas.  
- Código local tem alterações não commitadas; produção segue o Git `main` do repositório remoto. Divergências entre working tree e produção são possíveis.

---

## 18. Conclusão

O PDV tem base útil (bcrypt, refresh com hash, filtro de tenant na maioria dos serviços, ValidationPipe). Isso não compensa contas demo em produção, liquidação financeira confiada ao cliente e ausência de backup.

Nenhuma correção foi aplicada. A próxima etapa depende de autorização expressa, começando pela Fase 0.
