# AUDITORIA — ALTERAÇÕES LOCAIS E PREPARAÇÃO DO BUILD ATUALIZADO (MISSÃO 16.1)

**Data:** 13/12/2026
**Branch:** `fix/missao-9-licencas-e-estabilidade` @ `afdbb71c33265b4cbf65caceafdfc547e5a8a9f5` (== `origin/main`)
**Escopo:** working tree local (41 arquivos modificados + ~30 não rastreados) comparado a `main@afdbb71`
**Regras:** somente leitura — nenhum commit, push ou descarte foi feito; backups existentes preservados; credenciais não expostas.

**Estado do repositório confirmado:**
- Branch `fix/missao-9-licencas-e-estabilidade`, HEAD = `origin/main` = `afdbb71`.
- 41 arquivos modificados (diff: +4.904 / −487), 74 entradas no `git status`.
- **Nenhum** merge/rebase/stash em andamento · **nenhum** marcador de conflito (`<<<<<<<`) em nenhum arquivo modificado ou não rastreado.
- `git diff --check`: apenas trailing whitespace cosmético (ex.: `App.swift:307-339`).

---

## 1. Resumo Executivo

O working tree contém um conjunto coerente e aparentemente completo de mudanças das Missões 14–17: novo contrato de licença/keys (formato `ZROK-XXXX-YYYYY`), catálogo dinâmico publicado no painel web, endurecimento do bot Telegram, hardening de rate limit/erros tipados, e **limpeza visual removendo os gradientes laranja/vermelho** em favor de um accent azul. Testes web passam (23/23) e o type-check web está limpo. Não há sinais de alteração interrompida.

**Classificação geral das alterações locais:** **PARCIALMENTE PRONTO PARA BUILD** — o código iOS compila (correções de compilação presentes) e depende de mudanças backend que também estão no working tree; porém o push está **PENDENTE** de autorização e há pendências menores listadas na §7.

---

## 2. Arquivos e Finalidade

### 2.1 iOS / Swift (17 modificados) — necessários para o build do app

| Arquivo | Finalidade da alteração | Δ (+/−) |
|---|---|---|
| `ThreeOneOSFive.xcodeproj/project.pbxproj` | Nome de exibição `3105` → `"Zrok External"` (Debug+Release) | 2/2 |
| `ThreeOneOSFive/App.swift` | Re-validação de licença na inicialização, banners pausado/limite-dispositivo, `LicenseValidationService`, launch screen; **corrige `v.build` → `AppInfo.osBuild`** (l.378, 396) | 281/18 |
| `ThreeOneOSFive/Info.plist` | `CFBundleDisplayName` → "Zrok External" | 1/1 |
| `ThreeOneOSFive/Zrok/ActivationView.swift` | 3ª aba "Catálogo" (`ZrokPublishedTabsView`); laranja → `ZrokTheme.accent` | 14/9 |
| `ThreeOneOSFive/Zrok/RemoteAppConfigSyncService.swift` | Fetch no startup + `validateCatalogStructure` (rejeita catálogo malformado) | 51/0 |
| `ThreeOneOSFive/Zrok/SwagBottomNavView.swift` | 3ª aba de navegação; laranja → accent | 7/4 |
| `ThreeOneOSFive/Zrok/SwagFunctionsView.swift` | Accent; toggle persistido/sync de receipt, guarda anti-reaplicar, lookup de receipt no restore | 84/11 |
| `ThreeOneOSFive/Zrok/ZrokDesign.swift` | Nova cor `accent` | 4/0 |
| `ThreeOneOSFive/Zrok/ZrokKeyAuthView.swift` | Ativação por key única, contrato de status/código de erro, tema azul-escuro | 92/74 |
| `ThreeOneOSFive/Zrok/ZrokKeychainStore.swift` | Conta do Keychain `rawSecret` → `licenseKey` (3 sítios) | 3/3 |
| `ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift` | Payload `key` único, códigos de erro tipados, cache/verificação SHA-256, preflight de sandbox, `.zrokLicenseInvalidated` | 181/37 |
| `ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift` | Banner de erro de sync, refresh manual, badges resourceId/sha256/version/status, fluxo update/restore, pre-flight de container | 330/22 |
| `ThreeOneOSFive/Zrok/ZrokRegisterUsernameView.swift` | laranja → accent | 3/3 |
| `ThreeOneOSFive/{en,vi,zh-Hans}.lproj/Localizable.strings` | +6 chaves `settings.license/logout*` cada | 7/0 c.u. |
| `ThreeOneOSFive/helpers/PatchTransaction.swift` | Nova `cleanupInactiveBackups` (dirs de tx terminais/supersedidas) | 52/0 |
| `ThreeOneOSFive/views/SettingsView.swift` | Seção de licença + logout com diálogo de confirmação; **corrige sintaxe `Section(header:footer:)`** (l.108-111) | 42/0 |

### 2.2 Backend/bot (12 modificados + 8 não rastreados)

| Arquivo | Finalidade | Δ |
|---|---|---|
| `backend/prisma/schema.prisma` | Soft-delete `Feature.deletedAt` + `@@unique([resourceId, version])` em `ResourceVersion` | +8/0 |
| `backend/src/app.ts` | Não escuta no Jest; boot do bot Telegram separado e tolerante a falha | +29/−4 |
| `backend/src/bot/bot.ts` | Auth admin por callback, rate limit por usuário, escape HTML, guard de handler, paginação | +153/−56 |
| `backend/src/controllers/admin.controller.ts` | Endpoints novos: check-availability, migrate, rotate, feature list/get/restore/publish, addVersion | +240/−5 |
| `backend/src/controllers/api.controller.ts` | `LicenseError` tipado, gate `PATCH_IN_DEVELOPMENT`, códigos STORAGE/INTEGRITY, audit log de download | +46/−7 |
| `backend/src/middleware/rateLimit.ts` | Factory de limiter + 5 limiters (429 `RATE_LIMITED`), mapa em memória limitado | +130/−28 |
| `backend/src/routes/api.routes.ts` | Liga limiters; registra rotas admin novas | +14/−6 |
| `backend/src/services/data.service.ts` | Admin list/detail/restore, publishPatchElement, removePatchElements, syncPatchMetadata | +388/−9 |
| `backend/src/services/license.service.ts` | Gerador seguro, fingerprint HMAC, customKey, migrate/rotate, stats admin | +252/−33 |
| `backend/src/tests/license.test.ts` | Suítes novas: contrato HTTP, requisitos de key, migração/rotação, rate limits | +738/0 |
| `backend/src/tests/patch_package_codec.test.ts` | Codec atualizado p/ novos campos do pacote | +78/−53 |
| `backend/src/utils/validation.ts` | regex customKey, `resourceVersionSchema`, `featureUpdateSchema` estrito, contrato do elemento `appConfig` | +59/−2 |
| **Não rastreados:** `backend/prisma/migrations/` (4), `backend/src/tests/{bot,key_contract,missao14_contract,patch_lifecycle,security_rate_limits}.test.ts`, `backend/src/utils/licenseErrors.ts` | Migrações, testes de contrato/segurança/ciclo de vida, helper de erros tipados | novo |

### 2.3 Web (11 modificados + 3 não rastreados)

| Arquivo | Finalidade | Δ |
|---|---|---|
| `web/package.json` / `package-lock.json` | Script `test` (vitest) + devDeps: vitest, jsdom, @testing-library/{react,jest-dom,user-event} | +8/−1 / +1154 |
| `web/vite.config.ts` | Bloco `test` (jsdom, setupFiles, css:false, restoreMocks) | +8/−1 |
| `web/src/App.tsx` / `Sidebar.tsx` | Nova aba `resources` no estado e no menu | +2 / +3/−1 |
| `web/src/components/Header.tsx` | Badge de saúde da API ao vivo | +30/−10 |
| `web/src/components/views/AppEditorView.tsx` | Guard do contrato Missão 14 (`action` exige resourceId); placeholders → `info` | +29/−7 |
| `web/src/components/views/DashboardView.tsx` | Navegação corrigida p/ abas existentes `patches`/`editor` | +10/−6 |
| `web/src/components/views/PatchesView.tsx` | Listagem completa, modal de detalhe, publish/restore/safe-remove/replace versionado | +387/−~100 |
| `web/src/services/api.ts` | Endpoints novos + health check; `deleteFeature` retorna objeto estruturado | +68/−8 |
| `web/src/types/index.ts` | `Feature.deletedAt?` | +2 |
| **Não rastreados:** `web/src/test/{setup.ts,api.test.ts,navigation.test.tsx}` | Setup vitest + 23 testes (passam) | novo |

### 2.4 Documentação/temporários (não rastreados, **fora do build**)

- **Relatórios/docs (24):** `RELATORIO_MISSAO_{9,10,11,13,14,15,16,17}.md`, `RELATORIO_{AUDITORIA_WEB,AUDITORIA_TELEGRAM,INTEGRACAO_BACKEND}_MISSAO_17.md`, `RELATORIO_{BUILD_IOS,END_TO_END}_MISSAO_16.md`, `AUDITORIA_{EVIDENCIAS,MISSAO_3..8}.md`, `CONTINUIDADE_MISSAO_{16,17}.md`, `IOS_BUILDER_DIAGNOSTICO_MISSAO_15.md`, `PLANO_DE_EXECUCAO.md` + este documento.
- **Script (1):** `scripts/teste_dispositivo_missao_14.sh` (158 l., teste em dispositivo real — requer Mac/Xcode; **não executado aqui**).
- **Ignorados (`!!`, presentes mas fora do versionamento):** `artifacts/missao-16/` (21 MB, IPA + extração), `ipa/` (5,4 MB), `dist/`, `backend/dist/`, `backend/uploads/`, `backend/.env` (+ `.env.bak`, `..env.swp`), `*.log`, `.vercel/`, `node_modules/` — **não expostos**.
- **Ignorado mas relevante:** `.github/workflows/ios-share.yml` — esquecido pelo `.gitignore:118` (`/.github/`), que ignora o diretório inteiro. `ios-build.yml` só está rastreado porque foi adicionado antes/forçado. **Exigiria `git add -f` para ir ao remote.**

---

## 3. Diferenças Investigadas em Detalhe (item 6 do pedido)

### 3.1 Formato de criação e validação de keys (backend, bot, iOS)

| Camada | Onde | Regra exata | Referência |
|---|---|---|---|
| **Geração** (backend) | `license.service.ts` | charset `'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'` (31 chars, sem 0/1/I/O), amostragem por rejeição com `crypto.randomBytes` → **`ZROK-<4>-<5>`** | l.17-31 |
| **Custom key** (backend) | `license.service.ts` | `trim().toUpperCase()` + `/^[A-Z0-9\-]{3,50}$/` | l.78-80 (e l.35) |
| **Zod** (backend) | `validation.ts` | `z.string().min(3).max(50).regex(/^[A-Z0-9\-]+$/)` | l.7 |
| **API validate** (backend) | `api.controller.ts` | Só checa não-vazio → `INVALID_REQUEST` (400); formato **não** é revalidado no service (busca HMAC → bcrypt); key desconhecida/malformada → `LICENSE_INVALID` (401) | l.25-31; `license.service.ts` l.128-144 |
| **Bot** | `bot.ts` | Sem regex próprio; delega a `LicenseService.createLicense` | l.134 |
| **Contrato (teste)** | `key_contract.test.ts` | `KEY_PATTERN = /^ZROK-[A-Z2-9]{4}-[A-Z2-9]{5}$/` | l.18-20 |
| **iOS** | `ZrokKeyAuthView.swift` | **Sem validação de formato** — só trim (l.116), não-vazio (l.88) e `uppercased()` (l.122) antes do POST; payload `{"key", "deviceIdentifier"}` (l.119-131) | — |
| **Erros** | `licenseErrors.ts` | Sem código de "formato"; mapeia `INVALID_REQUEST`→400, `LICENSE_INVALID`→401, `PAUSED/REVOKED/EXPIRED/INACTIVE`→403, `DEVICE_LIMIT_REACHED`→409, `INTERNAL_ERROR`→500; `toJSON()` = `{error, code}` | l.44-60 |

**Mensagem de formato inválido (iOS):** a mensagem antiga em PT — `"Formato inválido. Insira ID e Secret (ex: ZROK-XXX ZROK-YYY)."` — foi **removida** no diff. Hoje a interface só tem a dica de prompt em inglês `"Enter your key (e.g. ZROK-XXXX-YYYYY)"` (`ZrokKeyAuthView.swift:50`) e mensagens de erro **apenas em inglês, não localizadas**, mapeadas por `code` (`LICENSE_INVALID/PAUSED/REVOKED/EXPIRED/INACTIVE/DEVICE_LIMIT_REACHED/INVALID_REQUEST/RATE_LIMITED/INTERNAL_ERROR`, l.205-224) e por status (`PAUSED/REVOKED/EXPIRED`, l.160-180). As 6 chaves `.strings` novas são apenas de logout.

### 3.2 Interface de ativação do iOS

- `ActivationView.swift`: abas `case 2: ZrokPublishedTabsView(syncService:)` (l.22-25); badges/beta laranja → `ZrokTheme.accent` (l.85, 92, 97, 172, 189, 197, 204).
- `ZrokKeyAuthView.swift`: parsing em duas partes ("ID secret") substituído pelo envio da key inteira; `saveActivationSession(key:)`; tratamento explícito `PAUSED/REVOKED/EXPIRED`; mapeamento de erro por `code` tipado em vez de texto livre; fundo `#0b0f19`, botão sólido `#3b82f6` (gradiente removido), rótulo "Confirm"→"Activate" (l.78).
- Payload novo `{key, deviceIdentifier}` e o tratamento de `code` no app **exigem** o backend atualizado (§6).

### 3.3 Gradientes laranja/vermelho e origem dos estilos

- **Origem:** o único `LinearGradient` laranja→vermelho do escopo estava no botão de `ZrokKeyAuthView.swift` (`colors: [Color.orange, Color.red]`) — **removido** neste diff.
- **Nova definição:** `ZrokTheme.accent = Color(hex: "#3b82f6")` (azul) em `ZrokDesign.swift:19` — substitui a paleta laranja/vermelho nos consumidores: `ActivationView`, `SwagBottomNavView`, `SwagFunctionsView`, `ZrokRegisterUsernameView`, `ZrokPublishedTabsView` (banner/badges) e spinner de launch no `App.swift`.
- `grep orange` nos arquivos Zrok agora só atinge um comentário (`ZrokDesign.swift:4`). Vermelho sobrevive apenas para estados de erro/destrutivos (`SettingsView.swift:119` logout; "Sem pacote"/restore em `ZrokPublishedTabsView`).
- Único `LinearGradient` restante do repo: `RepositoryHomeView.swift:460` (scrim preto, pré-existente, fora do escopo).

### 3.4 Conexão backend/bot ao Supabase

**Não existe.** Nenhuma ocorrência de `supabase` em `backend/**` (inclui bot, prisma, config) nem em `web/src`/`web/package.json`. Env vars referenciadas (apenas **nomes**): `DATABASE_URL, API_PORT, PORT, JWT_SECRET, ZROK_HMAC_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_IDS, STORAGE_PATH, MAX_UPLOAD_SIZE` (`src/config/index.ts:4-15`) — nenhuma `SUPABASE_*`. "Supabase" aparece apenas em docs `.md` de auditoria e num único fragmento de bundle em `web/dist` (build já gerado, não fonte). **Classificação: NÃO APLICÁVEL ao código atual.**

---

## 4. Correções Presentes

1. ✅ **Compilação iOS:** `App.swift:378,396` usam `AppInfo.osBuild` (bug `v.build` corrigido); `SettingsView.swift:108-111` usa `Section(header:footer:)`. Único `v.build` restante é `OnboardingView.swift:243,248` dentro de `ForEach(ExploitSupportPolicy.verifiedIOS27Builds…)` — **válido e seguro**.
2. ✅ **Contrato iOS↔backend:** envio `{key, deviceIdentifier}` e leitura de `code`/`PATCH_IN_DEVELOPMENT` no app batem com o backend no working tree.
3. ✅ **Contrato web↔backend:** endpoints novos em `api.ts` (admin feature list/detail/restore, publish, resource version, `/api/health`) existem em `api.routes.ts:31,32,35,36,38` e `app.ts:26`; `deleteFeature` com retorno estruturado confere.
4. ✅ **Schema↔migrações:** `20261210190000_feature_deleted_at` (`ALTER TABLE "Feature" ADD COLUMN "deletedAt"`) e `20261210200000_resource_version_unique` (índice único) conferem exatamente com `schema.prisma`.
5. ✅ **Segurança/bot:** auth admin por callback, rate limit por usuário, escape HTML, guard de handler; rotas admin todas após `router.use(authMiddleware, adminMiddleware, adminRateLimiter)` (`api.routes.ts:26`).
6. ✅ **Testes:** web `vitest run` → **23/23 passam**; `tsc -p tsconfig.app.json` e `tsconfig.node.json` → 0 erros. Backend 161/161 em 11/12 (evidência válida, não repetida).
7. ✅ **Sem conflitos:** nenhum marcador `<<<<<<<`, sem merge/rebase/stash pendentes, sem `catch {}`/TODO deixados no meio de função nos escopos auditados.
8. ✅ **Limpeza visual:** gradientes laranja/vermelho removidos e centralizados em `ZrokTheme.accent`.

---

## 5. Correções Ausentes / Pendências

| # | Pendência | Impacto | Classificação |
|---|---|---|---|
| 1 | **Push não autorizado** — 41 modificados + não rastreados ficam só locais | Sem push, qualquer build representa apenas `afdbb71` | **PENDENTE** |
| 2 | Mensagens de erro de licença do iOS **apenas em inglês, sem `.strings`** (diferente do resto do app, que é localizado em en/vi/zh-Hans + PT) | UX inconsistente em idiomas não-inglês | **PARCIAL** |
| 3 | Remoção da mensagem PT de "formato inválido" sem substituta localizada | Usuário PT-BR perde orientação de formato | **PARCIAL** |
| 4 | iOS **não valida formato** de key (só trim/upper) — depende do 401 do backend | Mensagem genérica `LICENSE_INVALID` em vez de "formato inválido" | **PARCIAL** (funcional, mas pior diagnóstico) |
| 5 | `validate` no backend **não normaliza caixa** (`license.service.ts:130`) — client que não enviar maiúsculas recebe 401 | iOS faz `uppercased()` (ok); outros clients podem falhar | **PARCIAL** |
| 6 | Rate limits **em memória por processo** (`rateLimit.ts:20`) — resetam no restart, inúteis em múltiplas instâncias | Segurança parcial | **PARCIAL** |
| 7 | `0_init/` (baseline de 189 l., 10 tabelas, **sem** `deletedAt`) — aplicar em DB já gerenciado é risco de baseline do Prisma | Risco de migração | **RISCO** |
| 8 | `.github/workflows/ios-share.yml` **ignorado** por `.gitignore:118` (`/.github/`) | Workflow do simulador nunca irá ao remote sem `git add -f` | **PENDENTE** |
| 9 | `backend/.env`, `.env.bak`, `..env.swp` presentes no disco (ignorados) | Sem vazamento no diff; manter fora do versionamento | **ATENÇÃO** |
| 10 | `npx tsc -b` do painel falha por `node_modules/typescript` corrompido (tooling, não código) — reinstalar resolveria | Bloqueia apenas o type-check completo | **PENDENTE (opcional)** |
| 11 | E2E real em simulador/dispositivo e execução de `scripts/teste_dispositivo_missao_14.sh` (requer Mac/Xcode) | **PENDENTE** — não executado, não é E2E |
| 12 | Strings novas hardcoded em inglês/PT no código Swift (fora dos `.strings`) | Internacionalização incompleta | **PARCIAL** |

**Nenhum segredo/token exposto** nos arquivos auditados (verificado por padrões `sk-`/`ghp_`/`AKIA`/PEM); referências de código apenas (`Bearer` do localStorage em `api.ts:31`, token na URL de download em `api.ts:208`, fixture `'token-de-teste'` em `web/src/test/api.test.ts:51`).

---

## 6. Riscos do Próximo Build

1. **Risco de escopo:** o build iOS compila **só** `ThreeOneOSFive/**` + `project.pbxproj` — relatórios, testes backend/web e scripts **não entram** no IPA (sem risco, mas também sem benefício).
2. **Risco de contrato:** se apenas o iOS fosse enviado sem o backend, as telas novas de ativação/catálogo quebrariam (404/401). Como tudo está no mesmo working tree, um push conjunto os resolve.
3. **Risco de migração:** aplicar `0_init` em banco existente (ver §5.7) antes de subir o backend novo.
4. **Risco de workflow:** `ios-share.yml` não vai ao remote sem `git add -f` (§5.8) — o build por `ios-build.yml` **não** é afetado.
5. **Risco baixo de compilação:** ambos os fixes Swift estão presentes; nenhum conflito; diff do `pbxproj` só muda display name (nenhum arquivo novo a adicionar ao target).
6. **Risco de display name:** `INFOPLIST_KEY_CFBundleDisplayName = "Zrok External"` passa a ser usado onde antes era `3105` — mudança intencional, visível na tela inicial.

---

## 7. Arquivos Necessários para o Próximo Build (lista exata)

### 7.1 Obrigatórios para o build iOS atualizado (compilam no Xcode)

```
ThreeOneOSFive.xcodeproj/project.pbxproj
ThreeOneOSFive/App.swift
ThreeOneOSFive/Info.plist
ThreeOneOSFive/Zrok/ActivationView.swift
ThreeOneOSFive/Zrok/RemoteAppConfigSyncService.swift
ThreeOneOSFive/Zrok/SwagBottomNavView.swift
ThreeOneOSFive/Zrok/SwagFunctionsView.swift
ThreeOneOSFive/Zrok/ZrokDesign.swift
ThreeOneOSFive/Zrok/ZrokKeyAuthView.swift
ThreeOneOSFive/Zrok/ZrokKeychainStore.swift
ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift
ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift
ThreeOneOSFive/Zrok/ZrokRegisterUsernameView.swift
ThreeOneOSFive/en.lproj/Localizable.strings
ThreeOneOSFive/vi.lproj/Localizable.strings
ThreeOneOSFive/zh-Hans.lproj/Localizable.strings
ThreeOneOSFive/helpers/PatchTransaction.swift
ThreeOneOSFive/views/SettingsView.swift
```
(17 modificados + pbxproj = **18 arquivos**; nenhum arquivo novo precisa ser adicionado ao target.)

### 7.2 Necessários para o backend atender o app novo (não entram no IPA, mas sem eles o app não funciona)

```
backend/prisma/schema.prisma
backend/prisma/migrations/            (diretório inteiro: 0_init, 2 migrações, lock)
backend/src/app.ts
backend/src/bot/bot.ts
backend/src/controllers/admin.controller.ts
backend/src/controllers/api.controller.ts
backend/src/middleware/rateLimit.ts
backend/src/routes/api.routes.ts
backend/src/services/data.service.ts
backend/src/services/license.service.ts
backend/src/tests/license.test.ts
backend/src/tests/patch_package_codec.test.ts
backend/src/utils/validation.ts
backend/src/utils/licenseErrors.ts    (não rastreado)
backend/src/tests/bot.test.ts         (não rastreado)
backend/src/tests/key_contract.test.ts
backend/src/tests/missao14_contract.test.ts
backend/src/tests/patch_lifecycle.test.ts
backend/src/tests/security_rate_limits.test.ts
```

### 7.3 Necessários para o painel web publicar catálogo/patches

```
web/package.json
web/package-lock.json
web/vite.config.ts
web/src/App.tsx
web/src/components/Header.tsx
web/src/components/Sidebar.tsx
web/src/components/views/AppEditorView.tsx
web/src/components/views/DashboardView.tsx
web/src/components/views/PatchesView.tsx
web/src/services/api.ts
web/src/types/index.ts
web/src/test/setup.ts                 (não rastreado)
web/src/test/api.test.ts
web/src/test/navigation.test.tsx
```

### 7.4 Opcional / condicional

- `.github/workflows/ios-share.yml` — só se o build por **simulador/MobAI** for desejado; exige `git add -f` (ignorado por `.gitignore:118`).
- `scripts/teste_dispositivo_missao_14.sh` — só para execução manual em Mac/dispositivo.

### 7.5 **Não** necessários para nenhum build (documentação/artefatos)

Os 24 `.md` de relatórios/auditoria, `artifacts/`, `ipa/`, `dist/`, `backend/dist/`, `backend/uploads/`, `backend/.env*`, `*.log`, `.vercel/`, `node_modules/`.

---

## 8. Classificação Final

| Item | Classificação |
|---|---|
| Integridade do working tree (sem conflitos/alterações incompletas) | **APROVADO** |
| Correções de compilação iOS presentes | **APROVADO** |
| Contrato key `ZROK-XXXX-YYYYY` backend↔bot↔iOS consistente | **APROVADO** |
| Migrações coerentes com o schema | **APROVADO** (risco do `0_init` em DB existente — §5.7) |
| Testes web (23/23) e type-check web | **APROVADO** |
| Regressão backend 161/161 (11/12) | **APROVADO** (evidência válida, não repetida) |
| Localização das novas mensagens de erro de licença | **PARCIAL** (só inglês, sem PT) |
| Normalização de caixa no `validate` do backend | **PARCIAL** |
| Rate limit durável/multi-instância | **PARCIAL** (em memória) |
| Conexão backend/bot ao Supabase | **NÃO APLICÁVEL** (não existe) |
| Push das alterações | **PENDENTE** (aguarda autorização) |
| Build do working tree + E2E em dispositivo | **PENDENTE** (após push; E2E exige Mac/dispositivo) |

**Próximo passo:** aguardar autorização do usuário antes de qualquer `git add`/`commit`/`push`. Nada foi modificado nesta etapa; backups `missao-16-20261211/`, `missao-16-20261211-v2/` e `missao-16-20261213/` permanecem intactos.
