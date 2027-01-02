# Checklist de Segurança — Sistema PDV Cashless

**Data da auditoria:** 31/12/2026  
**Modo:** somente leitura  
**Legenda:** `[x]` conforme · `[ ]` não conforme · `[~]` parcial / não verificado

Use este checklist no go-live e após cada correção. Não marque item como feito sem evidência.

---

## 1. Credenciais e segredos

- [ ] Contas de seed (`*.pdv.local`) desativadas em produção
- [ ] Senhas de seed removidas de README e docs
- [ ] Seed não executa com `NODE_ENV=production`
- [ ] `JWT_SECRET` forte, único, sem fallback `change_me` / `pdv_dev_secret`
- [ ] Senha do Postgres sem fallback `pdv_secret`
- [ ] `.env` fora do Git e fora da imagem Docker
- [ ] Tokens Focus NFe criptografados em repouso e mascarados na API
- [ ] API keys de integração não retornadas em listagens
- [ ] `android/keystore.properties` com permissão `0600`
- [ ] Keystore `.jks` fora de pastas sincronizadas
- [ ] Credenciais Cielo/MP rotacionáveis se o APK vazar
- [ ] Nenhum secret no frontend (`VITE_*` só URL pública)
- [x] `.env` e keystore não versionados (auditoria 31/12/2026)
- [ ] Logs sem senha, PIN, JWT ou token de pulseira

## 2. Autenticação e sessões

- [x] Senhas com bcrypt
- [x] Refresh token com hash e rotação
- [x] Logout revoga refresh
- [ ] Access token curto + refresh em cookie HttpOnly Secure SameSite
- [ ] Rate limiting em login, PIN, refresh e onboard
- [ ] Lockout após falhas
- [ ] Política de senha (tamanho, complexidade, senhas vazadas)
- [ ] 2FA para admin de tenant e platform admin
- [ ] Recuperação de senha com token de uso único
- [ ] JWT revalida usuário ativo e tenant não suspenso
- [ ] Troca de senha/papel revoga todas as sessões
- [ ] PIN: limite de tentativas e vínculo ao usuário, não busca linear no tenant
- [ ] `pin/set` só no próprio usuário ou admin do mesmo tenant

## 3. Autorização

- [ ] Toda rota autenticada declara permissão (negar por padrão)
- [ ] `exit` não acessa comandas, pagamentos, relatórios
- [ ] `cashier` não vende nem altera cardápio
- [ ] `bartender` não altera preço (`products.manage` removido)
- [ ] Admin de tenant não cria `platform_admin` nem `super_admin`
- [ ] `X-Tenant-Id` só para platform admin
- [ ] Objetos sempre filtrados por `tenant_id` (caixa, reserva, sessão PDV)
- [ ] UI protegida **e** backend protegido
- [ ] Impersonação de tenant auditada

## 4. APIs

- [x] ValidationPipe com whitelist
- [ ] CORS com allowlist de origens
- [ ] Helmet / headers: HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy
- [ ] Sem `X-Powered-By`
- [ ] Sem stack trace ou detalhe interno em 500
- [ ] Sem SSRF em impressoras e webhooks (bloquear IPs privados)
- [ ] DANFE/HTML com escape
- [ ] Onboard e leads com anti-abuso
- [ ] Health sem informação desnecessária
- [x] Sem upload de arquivos no backend (superfície atual)
- [ ] TypeORM atualizado (advisory SQLi)

## 5. Segurança financeira (prioridade máxima)

- [ ] Preço sempre lido do catálogo no backend
- [ ] Desconto com alçada, teto, motivo e auditoria
- [ ] PIX só confirma por webhook/consulta ao PSP
- [ ] Cartão só confirma com ID da adquirente validado
- [ ] `POST /comandas/:id/pay` não aceita PIX/cartão “já pagos” pelo cliente
- [ ] Cortesia só supervisor/admin
- [ ] Dinheiro exige caixa aberto
- [ ] Idempotência em pay/confirm/recharge
- [ ] Lock transacional contra pagamento duplicado
- [ ] Troco calculado no backend
- [ ] Sangria/suprimento com tenant, tipo e valor validados
- [ ] Cancelamento/estorno auditados
- [ ] Venda paga imutável
- [ ] Relatórios batem com pagamentos confirmados pelo PSP

## 6. Banco de dados

- [ ] `TYPEORM_SYNC=false` em produção
- [ ] Migrations versionadas
- [ ] Postgres sem porta pública
- [ ] TLS com verificação de certificado quando o banco for remoto
- [ ] Usuário de aplicação sem SUPERUSER
- [ ] CPF e dados financeiros com acesso mínimo
- [ ] Backup automático testado
- [ ] Sem synchronize em produção

## 7. VPS e EasyPanel

- [x] HTTPS em `pdv.pyrou.com.br`
- [x] HTTP redireciona para HTTPS
- [x] 2FA no admin EasyPanel
- [ ] Porta 3000 do EasyPanel fechada na internet (hoje aberta em HTTP)
- [ ] SSH só por chave, origem restrita
- [ ] Firewall: apenas 22 (restrito), 80, 443
- [ ] Painéis pgAdmin/pgWeb/MinIO com MFA e restrição
- [ ] Postgres de outros projetos sem `exposedPort` público
- [ ] Headers de segurança no Traefik/nginx
- [ ] Limites de CPU/RAM nos containers do PDV
- [ ] Scan de imagens habilitado
- [ ] Logs centralizados com retenção
- [ ] Separar PDV de outros sistemas críticos na mesma VPS, se possível

## 8. Uploads e arquivos

- [x] Sem endpoint de upload no backend atual
- [ ] Se upload for adicionado: MIME, extensão, tamanho, storage privado, antivírus
- [ ] APKs e keystores fora de diretório público do site

## 9. Logs e auditoria

- [~] Login auditado
- [ ] Falha de login auditada
- [ ] Logout auditado
- [ ] Alteração de usuário/papel/senha
- [ ] Alteração de preço
- [ ] Desconto, cancelamento, estorno, pagamento
- [ ] Sangria/suprimento
- [ ] Estoque
- [ ] Abertura/fechamento de caixa (já existe)
- [ ] Sem senha/token no log
- [ ] Relógio NTP e retenção definida

## 10. Dependências

- [ ] `npm audit` backend sem critical/high em produção
- [ ] `npm audit` web sem high
- [ ] Lockfile commitado e `npm ci` no Docker
- [ ] Plano de patch mensal
- [ ] Imagens base pinadas por digest

## 11. Backup e recuperação

- [ ] Backup diário do Postgres/volume `pdv_pgdata`
- [ ] Cópia fora da VPS
- [ ] Retenção definida (ex.: 7/30/90)
- [ ] Backup criptografado
- [ ] Teste de restauração documentado
- [ ] RPO/RTO acordados
- [ ] Backup de arquivos fiscais (XML NFC-e)

## 12. LGPD

- [x] Consentimento no cadastro de cliente
- [x] Páginas de privacidade e termos
- [ ] CPF mascarado em listagens
- [ ] Direito de exclusão/anonimização
- [ ] Retenção definida
- [ ] Inventário de dados e operadores
- [ ] DPA com Supabase, Focus NFe e adquirentes
- [ ] Acesso a dados pessoais auditado
- [ ] Minimização no app Android (não logar CPF)

## 13. Android / maquininha

- [x] Cleartext HTTP bloqueado
- [ ] Token em EncryptedSharedPreferences
- [ ] Sem senha demo pré-preenchida em release
- [ ] Certificate pinning (recomendado)
- [ ] Ofuscação/release signing controlado
- [ ] Activities exported revisadas

## 14. Go-live mínimo (bloqueante)

Não colocar tenant real em produção enquanto qualquer item abaixo estiver aberto:

1. Contas seed ativas  
2. Pagamento eletrônico confirmável sem PSP  
3. Admin de tenant capaz de virar platform admin  
4. JWT/DB com segredo default  
5. Backup inexistente  
6. Porta 3000 do painel EasyPanel pública  
7. CORS refletindo qualquer origem  

---

## Registro de verificação

| Data | Ambiente | Responsável | Resultado |
|---|---|---|---|
| 2026-12-31 | Produção + código local | Auditoria somente leitura | Não conforme — risco CRÍTICO |

Próxima revisão: após a Fase 0 de contenção, com autorização expressa.
