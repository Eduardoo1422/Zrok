# AUDITORIA_MISSAO_5 — Auditoria de Produção e Preparação de Homologação do Zrok

Data: 2026-12-10
Diretório: `/home/guest/Zrok-primeira-versão`
Escopo: auditoria e planejamento. Nenhuma alteração de código, configuração, banco ou deploy foi realizada.

---

## 1. Resumo executivo

- O repositório está íntegro na branch `main` (HEAD `afdbb71`) com **21 arquivos rastreados modificados** que são trabalho intencional anterior (recuperados, não descartados) + 4 relatórios Markdown não rastreados.
- O backend está **estruturalmente preparado para o Render** (Dockerfile, health check, porta via `PORT`, `npm start`), mas **não há `render.yaml`** — toda configuração de produção é externa e **NÃO COMPROVADA**.
- A conexão com o Supabase de produção continua **NÃO COMPROVADA**; os dois hosts históricos estão em **regiões diferentes** (dois projetos distintos), indicando URL desatualizada em algum momento.
- **Segredos:** nenhum credencial versionada; `.env*` ignorados corretamente. Lacuna: `.env.example` incompleto (`DIRECT_URL`, `ZROK_HMAC_SECRET` ausentes).
- **Migrations:** nunca existiu `prisma/migrations` no Git → schema aplicado manualmente (`db push` provável). Risco de *schema drift*.
- **CI/CD:** apenas workflows iOS manuais; **nenhum teste de backend roda automaticamente**; nenhum deploy automático (logo, nenhum risco de deploy acidental).

---

## 2. Inventário dos 21 arquivos modificados (git diff)

Branch `main`, HEAD `afdbb71`, 1423 inserções / 215 remoções. Nenhum descartado.

### Backend (8 arquivos)
| Arquivo | Mudança | Classificação |
|---|---|---|
| `backend/src/app.ts` | Guard `NODE_ENV !== 'test'` no `app.listen` + `export { app }` (para Supertest) | COMPROVADO POR CÓDIGO — intencional |
| `backend/src/controllers/admin.controller.ts` | +`checkAvailability`, `migrate`, `rotate` | COMPROVADO POR CÓDIGO — intencional |
| `backend/src/middleware/rateLimit.ts` | +`adminRateLimiter` (30 req/min) e `.unref()` nos timers | COMPROVADO POR CÓDIGO — intencional |
| `backend/src/routes/api.routes.ts` | `adminRateLimiter` no bloco admin + 3 rotas novas | COMPROVADO POR CÓDIGO — intencional |
| `backend/src/services/license.service.ts` | +`checkKeyAvailability`, `customKey`, `migrateLegacyLicense`, `rotateLicense` (transações Prisma) | COMPROVADO POR CÓDIGO — intencional |
| `backend/src/tests/license.test.ts` | +452 linhas (testes de migração/rotação/limite) | COMPROVADO POR TESTE — 55 testes PASS |
| `backend/src/tests/patch_package_codec.test.ts` | Refatoração de testes do codec | COMPROVADO POR TESTE — PASS |
| `backend/src/utils/validation.ts` | +schema `customKey` (Zod) | COMPROVADO POR CÓDIGO — intencional |

### iOS (13 arquivos)
| Arquivo | Mudança | Classificação |
|---|---|---|
| `ThreeOneOSFive.xcodeproj/project.pbxproj` | `INFOPLIST_KEY_CFBundleDisplayName`: `3105` → `Zrok External` | COMPROVADO POR CÓDIGO — conforme missão |
| `ThreeOneOSFive/Info.plist` | `CFBundleDisplayName`: `3105` → `Zrok External` | COMPROVADO POR CÓDIGO — conforme missão |
| `ThreeOneOSFive/App.swift` | +`validateStoredLicense()` (revalidação na abertura/mudança de cena), estados `isValidatingLicense`/`isLicensePaused` | COMPROVADO POR CÓDIGO — intencional |
| `ThreeOneOSFive/Zrok/ZrokKeychainStore.swift` | Migração de conta Keychain `rawSecret` → `licenseKey`; notificação `zrokLicenseInvalidated` | COMPROVADO POR CÓDIGO — intencional |
| `ThreeOneOSFive/Zrok/ZrokKeyAuthView.swift` | Reescrita da tela de ativação (cores sólidas, textos EN) | COMPROVADO POR CÓDIGO — conforme missão |
| `ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift` | Ajustes no fluxo de download de patches | COMPROVADO POR CÓDIGO |
| `ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift`, `SwagFunctionsView.swift` | Ajustes de UI/abas publicadas | COMPROVADO POR CÓDIGO |
| `ThreeOneOSFive/helpers/PatchTransaction.swift` | +52 linhas (transação/recuperação de patches) | COMPROVADO POR CÓDIGO |
| `ThreeOneOSFive/views/SettingsView.swift` | +41 linhas | COMPROVADO POR CÓDIGO |
| `en/vi/zh-Hans .lproj/Localizable.strings` | +7 linhas cada (traduções) | COMPROVADO POR CÓDIGO |

**Nenhum relatório anterior está entre os 21** — os 4 Markdown (`AUDITORIA_EVIDENCIAS.md`, `AUDITORIA_MISSAO_3.md`, `AUDITORIA_MISSAO_4.md`, `PLANO_DE_EXECUCAO.md`) são untracked (`??`).

**RISCO IDENTIFICADO (geral):** essas alterações não estão commitadas — um `git clean`/checkout acidental as perderia. Preservação é responsabilidade do usuário (commit é proibido nesta missão).

---

## 3. Situação do Render

| Item | Evidência | Classificação |
|---|---|---|
| `render.yaml` | Inexistente no repositório | COMPROVADO POR CÓDIGO (ausente) |
| Comando de build | `npm run build` (`tsc`) — `backend/package.json` | COMPROVADO POR CONFIGURAÇÃO |
| Comando de start | `npm start` → `node dist/app.js` | COMPROVADO POR CONFIGURAÇÃO |
| Porta | `config.port` = `process.env.PORT \|\| API_PORT` (default 3000) → compatível com injeção `PORT` do Render | COMPROVADO POR CÓDIGO |
| Health check | `GET /api/health` → `{status:'ok'}` (`app.ts:26`) | COMPROVADO POR CÓDIGO |
| Dockerfile | `node:20-bookworm-slim` + OpenSSL + `npm ci` + `prisma generate` + build (corrige problema anterior de OpenSSL, commit `2604ec7` de 2026-10-17 "Fix Prisma OpenSSL compatibility on Render") | COMPROVADO POR CONFIGURAÇÃO |
| Bind de rede | `app.listen(PORT)` sem host explícito → 0.0.0.0 | COMPROVADO POR CÓDIGO |
| CORS | Origin: `http://localhost:5173` e `https://3105-teal.vercel.app` | COMPROVADO POR CÓDIGO |
| Variáveis obrigatórias | `DATABASE_URL`, `JWT_SECRET` (≥32), `ZROK_HMAC_SECRET` (≥32) — Zod **derruba** o startup se ausentes; `DIRECT_URL` só para CLI; `API_PORT`/`PORT`, `TELEGRAM_*` (opcionais), `STORAGE_PATH`, `MAX_UPLOAD_SIZE` | COMPROVADO POR CÓDIGO |
| Deploy real no Render | **Não verificável daqui** | DEPENDE DE AÇÃO EXTERNA |

**Problemas possíveis de inicialização (RISCO IDENTIFICADO):**
1. `ZROK_HMAC_SECRET` ausente → crash imediato no parse Zod de `config/index.ts`.
2. `STORAGE_PATH` não persistente no Render (filesystem efêmero) → arquivos `.3105` perdidos entre deploys/reinícios.
3. Prisma Engine em runtime requer `DATABASE_URL` válida com rede alcançável (causa do erro histórico).

---

## 4. Situação do Supabase

| Item | Evidência | Classificação |
|---|---|---|
| Prisma 5.22.0 + PostgreSQL | `prisma validate` OK; conexão real local executada (10 tabelas, leituras) | COMPROVADO POR TESTE (local) |
| `DATABASE_URL` vs `DIRECT_URL` | `url = env("DATABASE_URL")`, `directUrl = env("DIRECT_URL")` no schema | COMPROVADO POR CÓDIGO |
| Runtime sem `DIRECT_URL` | Teste empírico: `PrismaClient` consultou `category.count()=51` com `DIRECT_URL` removida | COMPROVADO POR TESTE → `DIRECT_URL` só é exigida por `prisma migrate/db push` |
| Session vs Transaction Pooler | Porta 5432 = Session (compatível com Prisma sem `pgbouncer=true`); 6543 = Transaction (exige `?pgbouncer=true&connection_limit=1`) | COMPROVADO POR CONFIGURAÇÃO (conhecimento de infra Supabase) |
| SSL | URL histórica (`.env.bak`) **sem** `sslmode`; Supabase exige TLS na prática | RISCO IDENTIFICADO |
| Pool/timeout no código | `new PrismaClient()` sem opções → defaults (connection_limit ≈ 2×CPUs+1, pool_timeout 10s) | COMPROVADO POR CÓDIGO |
| Hosts históricos | `.env.bak`: `aws-0-sa-east-1` (2 ocorrências: DATABASE_URL e DIRECT_URL); erro relatado: `aws-1-ca-central-1` | COMPROVADO POR CONFIGURAÇÃO — **regiões diferentes = projetos Supabase distintos** (região é fixa por projeto); pelo menos uma URL está desatualizada/incorreta |
| Conectividade TCP de produção | Não testada (acesso a produção proibido). DNS resolver ≠ prova de conectividade TCP | NÃO COMPROVADO |
| Conexão persistente / reconexão | Sem lógica de retry/reconnect no código além dos defaults do Prisma | RISCO IDENTIFICADO |

---

## 5. Auditoria de segredos

| Verificação | Resultado | Classificação |
|---|---|---|
| `.gitignore` | Regras para `.env`, `.env.*`, `backend/.env*`, `web/.env*` com exceção `!.env.example` (linhas 36-46) | COMPROVADO POR CONFIGURAÇÃO |
| `.env` / `.env.bak` rastreados? | `git check-ignore` confirma ambos ignorados; só `.env.example` versionado | COMPROVADO POR TESTE |
| Credenciais hardcoded no código | Nenhuma (única URL é a dummy `localhost` em `src/tests/setup.ts`) | COMPROVADO POR CÓDIGO |
| Defaults inseguros no código | Nenhum (`change_me`/`supersecret` só em arquivos não rastreados de exemplo/docker-compose local) | COMPROVADO POR CÓDIGO |
| Secrets nos workflows iOS | Uso correto de `${{ secrets.IOS_CERTIFICATE* }}` etc. | COMPROVADO POR CONFIGURAÇÃO |
| `.env.example` completo? | **NÃO** — faltam `DIRECT_URL` e `ZROK_HMAC_SECRET` (obrigatórios) e `MAX_UPLOAD_SIZE` | RISCO IDENTIFICADO |
| Segredos expostos nesta auditoria | Nenhum valor de credencial impresso | COMPROVADO POR CONFIGURAÇÃO |

---

## 6. Situação das migrations

| Verificação | Resultado | Classificação |
|---|---|---|
| `backend/prisma/migrations/` | Inexistente **nunca existiu no Git** (`git log --all -- backend/prisma/migrations` vazio) | COMPROVADO POR TESTE |
| Scripts `migrate`/`db push` no `package.json` | Nenhum | COMPROVADO POR CÓDIGO |
| Como o schema foi aplicado | Provavelmente `prisma db push` manual (sem histórico); schema local aplicado com sucesso (10 tabelas) | NÃO COMPROVADO (método exato) |
| Evidência Git | Schema alterado em ≥3 commits (`354ce23`, `debf5cb`, `afdbb71`) sem migration correspondente | COMPROVADO POR TESTE |
| Sincronização produção ↔ schema | **NÃO COMPROVADA** | DEPENDE DE AÇÃO EXTERNA |

**Estratégia segura para introduzir migrations (não implementada):**
1. Nunca rodar `migrate dev`/`db push` contra produção primeiro.
2. Criar banco de homologação isolado → rodar `prisma migrate diff --from-schema-datamodel --to-migrations` (ou `migrate dev --create-only`) para gerar o baseline do schema atual **sem aplicar** em produção.
3. Revisar o SQL gerado, aprovar, e então aplicar via `prisma migrate deploy` (somente leitura de estado + aplicação versionada) em homologação e depois produção, em janela controlada.
4. Adotar `migrate deploy` no build do Render (idempotente) apenas após validação em homologação.
5. Nunca usar `migrate reset` em produção.

---

## 7. Situação do CI/CD

| Verificação | Resultado | Classificação |
|---|---|---|
| Workflows existentes | Apenas `ios-build.yml` e `ios-share.yml` (builds iOS manuais) | COMPROVADO POR CONFIGURAÇÃO |
| Testes de backend automáticos? | **Não** — nenhum workflow roda `npm test` do backend | COMPROVADO POR CONFIGURAÇÃO |
| Serviço PostgreSQL em CI | Nenhum | COMPROVADO POR CONFIGURAÇÃO |
| Testes dependem de `.env`? | Sim: `config/index.ts` importa `dotenv/config`; `setup.ts` injeta valores de teste | COMPROVADO POR CÓDIGO |
| Deploy automático | **Nenhum** (busca por `deploy`/`render`/`vercel` nos workflows: vazia) | COMPROVADO POR CONFIGURAÇÃO |
| Risco de deploy acidental | **Baixo** — disparos são tags `ios-build/*`/`ios-share/*` ou `workflow_dispatch`; deploy de backend é manual no painel | COMPROVADO POR CONFIGURAÇÃO |

**Pipeline futura proposta (NÃO implementada):**
1. Job `backend-test`: Node 20 + serviço `postgres:15` + `npm ci` + `npm test` (exigiria separar testes mock vs. real ou prover DB).
2. Job `backend-lint`/`tsc`: `npm run build` como verificação de tipos.
3. Job `web-build`: build do painel Vite.
4. Proteção: nenhum job com credenciais de produção; deploy continua manual.
5. Opcional: job de `prisma validate` para impedir quebra de schema.

---

## 8. Plano de homologação seguro

| # | Etapa | Pré-requisitos | Riscos |
|---|---|---|---|
| 1 | Criar **projeto Supabase separado** (homologação) | Conta Supabase/autorização do dono | Custo; compartilhar segredos por engano |
| 2 | Aplicar schema no banco de homologação | Gerar baseline via `migrate diff`/`--create-only` (nunca `db push` em produção) | Divergência produção↔homologação |
| 3 | Estratégia de conexão Prisma | `DATABASE_URL` (pooler session, porta 5432 ou 6543+`pgbouncer=true`) com `sslmode=require`; `DIRECT_URL` direto para CLI | Porta/SSL errados reproduzem o erro "Can't reach" |
| 4 | Ambiente Render de homologação | Service separado, env vars próprias (`ZROK_HMAC_SECRET`, `JWT_SECRET` distintos), `STORAGE_PATH` persistente (disco) | `ZROK_HMAC_SECRET` ausente → crash; storage efêmero |
| 5 | Testes de criação e ativação de licenças | API + banco homologados; `npm test` + chamadas reais `POST /admin/license` e `/license/activate` | Dados de teste poluindo homologação |
| 6 | Pausa, reativação, revogação | Mesmo ambiente; validar estados via API/DB | Estado inconsistente entre iOS/API |
| 7 | Persistência de dispositivos | Ativação com `deviceIdentifier` real simulado | Estouro de `maxDevices` |
| 8 | Telegram em ambiente separado | Bot de teste + `TELEGRAM_BOT_TOKEN`/`TELEGRAM_ADMIN_IDS` próprios | Envio acidental a produção: usar outro bot |
| 9 | Integração API + banco | Smoke test completo: login admin → criar key → ativar → download `.3105` | Falha de rede ser confundida com revogação |
| 10 | Critérios de aprovação | (a) 112 testes PASS com banco real; (b) todos os 6 estados de licença observados ponta a ponta; (c) health check estável 24h; (d) zero erros em logs; (e) rollback documentado | Falsa aprovação por teste só com mock |

---

## 9. Riscos críticos

1. **RISCO IDENTIFICADO — Trabalho não commitado:** 21 arquivos (+1423 linhas) sem commit; qualquer operação destrutiva os perde. (Commit proibido aqui → ação do usuário.)
2. **RISCO IDENTIFICADO — Schema sem migration history:** impossível saber se produção está sincronizada; atualizações futuras podem quebrar produção silenciosamente.
3. **RISCO IDENTIFICADO — `.env.example` incompleto:** novo ambiente montado a partir dele falha no startup (falta `ZROK_HMAC_SECRET`) e nas migrations (falta `DIRECT_URL`).
4. **RISCO IDENTIFICADO — Storage efêmero no Render:** arquivos `.3105` e configurações em disco podem ser perdidos.
5. **RISCO IDENTIFICADO — URL de produção divergente:** dois hosts de regiões diferentes no histórico; sem `sslmode` na URL antiga.
6. **NÃO COMPROVADO — funcionalidade em produção:** nenhum teste contra Supabase/Render reais foi possível.
7. **RISCO IDENTIFICADO — testes de banco real sem CI:** os 59 testes que exigem PostgreSQL local não rodam em automação alguma.

---

## 10. Próximas cinco prioridades técnicas

1. **Commitar (ou exportar) os 21 arquivos modificados** — ação do usuário; única forma de preservar o trabalho acumulado.
2. **Ação externa:** criar Supabase de homologação + configurar `DATABASE_URL`/`DIRECT_URL` com `sslmode=require` e porta correta, e testar TCP do Render para o pooler (fecha o diagnóstico do erro "Can't reach").
3. **Introduzir `prisma migrate` com baseline** (a partir de homologação, nunca `db push` em produção) para eliminar o risco de *schema drift*.
4. **Completar `.env.example`** (`ZROK_HMAC_SECRET`, `DIRECT_URL`, `MAX_UPLOAD_SIZE`) e adicionar workflow CI de backend (build + `npm test` com serviço PostgreSQL).
5. **Persistência de storage no Render** (disco ou armazenamento externo) antes de homologar uploads de patches `.3105`.

---

*Classificações utilizadas: COMPROVADO POR CÓDIGO, COMPROVADO POR CONFIGURAÇÃO, COMPROVADO POR TESTE, NÃO COMPROVADO, RISCO IDENTIFICADO, DEPENDE DE AÇÃO EXTERNA.*

*Missão concluída sem alterar nenhum arquivo de código ou configuração, sem expor credenciais, sem deploy, commit, push ou alteração de banco. Único arquivo criado: este relatório.*
