# RELATÓRIO — MISSÃO 13: Sistema de Gestão de Patches (painel, versões, catálogo dinâmico, substituição/remoção real)

- **Data:** 10/12/2026
- **Repositório:** `/home/guest/Zrok-primeira-versão`
- **Branch:** `fix/missao-9-licencas-e-estabilidade` @ `afdbb71` (inalterado — nenhum commit nesta missão)
- **Estado final:** 27 arquivos modificados / 14 não rastreados (2866+/330− vs HEAD)
- **Classificação de evidência usada neste relatório:** *comprovado* = executado e verificado nesta máquina; *não comprovado* = não pôde ser executado aqui (motivo explicitado).

---

## 1. Resumo executivo

A Missão 13 auditou e completou o trabalho parcial deixado pelo Gemini na gestão de patches:

1. **Etapa 2:** os 10 pontos do trabalho parcial do Gemini foram verificados contra o código real (codec `.3105`, rotas, multer, schema Prisma). A validação de magic bytes `3105PATCH\0` **não era invenção** — confere com `PatchPackageCodec.swift`, `ZrokPatchDownloadManager.swift` e o upload original. Foram encontrados e corrigidos **6 problemas reais** (validação depois da escrita, sem 404/409, vazamento de erro, numeração de versão colidível, parâmetro `tx` inexistente no Prisma, `update` sem whitelist).
2. **Etapa 3:** sistema de gestão completo — listagem admin de todos os patches (inclusive desativados/arquivados), detalhe com histórico de versões, **publicação no catálogo iOS** com vínculo permanente `resourceId`, **disponibilidade** sincronizada, **remoção segura** (arquivamento restaurável, nunca destrutivo) e **restauração**; painel `PatchesView` reescrito com todas as ações.
3. **Etapa 4:** catálogo dinâmico iOS passa a exibir **versão** e estado **Indisponível**, com guarda para elemento sem UUID — os cinco grupos existentes (HS Alto, Pescoço, Peito, Holograma, Referência) não foram tocados.
4. **Etapa 5/6:** substituição real **comprovada** no caminho servidor→API (nova versão servida no download, SHA-256 conferido), além de renomear/substituir/remover/restaurar com **ID permanente**.
5. **Migrações versionadas locais** (3, incluindo baseline `0_init` + `deletedAt` + unique `(resourceId, version)`) — **apenas no banco local `zrokdb`**; produção intocada.

**Verificação final: backend `tsc` 0 erros · `npm test` 147/147 (10 suítes) · `prisma validate` ok · `migrate diff` vazio · web `build` ok · `lint` exit 0.**

---

## 2. Etapa 1 — Inventário e preservação

| Item | Estado |
|---|---|
| Branch/commit | `fix/missao-9-licencas-e-estabilidade` @ `afdbb71` — **nenhum commit, push, reset ou clean** |
| Modificados vs HEAD | 27 (22 prévios + `data.service.ts`/`api.ts` do Gemini + arquivos desta missão) |
| Não rastreados | 14 (12 prévios + `patch_lifecycle.test.ts` + `prisma/migrations/`) |
| Trabalho do Gemini | exatamente 4 arquivos: `admin.controller.ts` (+75), `api.routes.ts` (+8), `data.service.ts` (+65), `web/src/services/api.ts` (+7) |
| Backups existentes | `missao-8-20261210/`, `missao-10-20261210/`, `missao-11-20261210/`, `missao-11-20261210-b/`, `missao-13-20261210/` (snapshot **pré-Gemini**) + branch `backup/pre-missao-8-2026-12-10` — **todos preservados** |
| Modificações prévias preservadas | sim — nada foi descartado, sobrescrito ou revertido |

---

## 3. Etapa 2 — Auditoria do trabalho parcial do Gemini + correções

### 3.1 Os 10 pontos verificados

| # | Ponto | Verificação contra o código real | Veredito |
|---|---|---|---|
| 1 | Magic bytes `3105PATCH\0` (10 bytes) | Casa com `PatchPackageCodec.swift:7` (`magic = Data("3105PATCH\0".utf8)`), `ZrokPatchDownloadManager.swift:148`, upload original (`admin.controller.ts:124`) e cabeçalho real dos `.3105` (`33313035 50415443 4800` + `bplist00`) | **Real — mantida** |
| 2 | Proteção da rota | `POST /admin/resource/:id/version` está depois de `router.use(authMiddleware, adminMiddleware, adminRateLimiter)` | OK |
| 3 | Upload | Mesmo multer do upload original (`memoryStorage`, `MAX_UPLOAD_SIZE`, `.single('file')`) | OK |
| 4 | Compatibilidade de schema | `releaseNotes` existe em `ResourceVersion`; `Resource` não tem `storageKey` (está na versão) | OK |
| 5 | Validação do corpo | `resourceVersionSchema` inexistente | **Corrigido** (adicionada em `validation.ts`) |
| 6 | Ordem da validação | Corpo validado **depois** de gravar o arquivo | **Corrigido** (valida antes de `saveFile`) |
| 7 | Recurso inexistente | Sem 404 definido | **Corrigido** → `404 Resource not found` |
| 8 | Versão duplicada | Sem 409 definido | **Corrigido** → `409 Version already exists: <v>` |
| 9 | Vazamento de erro | `catch` devolvia internos | **Corrigido** → `500` genérico + `console.error('[admin] addVersion failed:', …)` |
| 10 | `createVersion` | Numeração colidia, sem re-checagem, `mimeType` não atualizava, parâmetro `tx?: PrismaClient` quebrado (client de transação Prisma não tem `$transaction`) | **Reescrito**: numeração `1.<n>.0` avançando sobre colisões, re-checagem dentro da transação, `mimeType` atualizado, parâmetro removido |

**Achado extra (não relatado pelo Gemini):** `AdminFeatureController.update` repassava `req.body` cru ao Prisma (campos arbitrários, incluindo `id`/`deletedAt`). **Corrigido** com `featureUpdateSchema` (whitelist `.strict()`).

### 3.2 Correções aplicadas nesta missão

- `backend/src/utils/validation.ts`: `resourceVersionSchema`; `featureUpdateSchema` (whitelist estrita); `appConfigSchema` aceita `resourceId`/`version` nos elementos (antes o zod *stripava* e o iOS caía em fallback 404).
- `backend/src/controllers/admin.controller.ts`: `addVersion` validado→404→409→500 genérico, rollback de arquivo em falha de DB, mapeamento `P2002`→409; `AdminFeatureController` reescrito (list/get/update validado/delete seguro/restore/publish).
- `backend/src/services/data.service.ts`: `createVersion` reescrito; `serviceError(status)`; `FeatureService.listForAdmin/getDetail/update/delete/restore`; `ConfigService.publishPatchElement/removePatchElements/syncPatchAvailability`.
- `backend/src/routes/api.routes.ts`: rotas novas `GET /admin/feature`, `GET /admin/feature/:id`, `POST /admin/feature/:id/restore`, `POST /admin/patch/:featureId/publish`.
- `backend/src/controllers/api.controller.ts`: auditoria `RESOURCE_DOWNLOADED` no download (best-effort, nunca bloqueia).

**Risco residual da Etapa 2 (unique `(resourceId, version)`): RESOLVIDO** — como a infra de migrações passou a existir, foi adicionada a constraint `@@unique([resourceId, version])` com migração `20261210200000_resource_version_unique` (banco local sem duplicatas: conferido antes de aplicar).

---

## 4. Etapa 3 — Sistema de gestão (backend + painel)

### 4.1 Banco (migrações versionadas — somente local)

| Migração | Conteúdo | Aplicação |
|---|---|---|
| `0_init` | baseline do schema pré-migração (snapshot pré-Gemini) via `migrate resolve --applied` | local (`zrokdb`) |
| `20261210190000_feature_deleted_at` | `Feature.deletedAt TIMESTAMP(3)` nullable (1 coluna, sem perda) | local |
| `20261210200000_resource_version_unique` | `UNIQUE (resourceId, version)` | local |

Verificações pós-aplicação: `prisma migrate diff` schema↔banco **vazio**; dados preservados (55 features / 54 resources / 54 versions / 55 categories); cliente Prisma regenerado.

### 4.2 Endpoints (todos atrás de `auth + admin + rate-limit`)

| Método | Rota | Função |
|---|---|---|
| GET | `/admin/feature` | lista **todos** (ativos, desativados e arquivados) com recursos+versões |
| GET | `/admin/feature/:id` | detalhe permanente com histórico completo |
| PUT | `/admin/feature/:id` | rename/metadados/disponibilidade (whitelist; `id` e `deletedAt` não forjáveis) |
| DELETE | `/admin/feature/:id` | **remoção segura** (ver 4.3) |
| POST | `/admin/feature/:id/restore` | restauração |
| POST | `/admin/patch/:featureId/publish` | publica no catálogo iOS |
| POST | `/admin/resource/:id/version` | substituição = nova versão (Etapa 2) |

### 4.3 Remoção segura (nunca destrutiva)

1. `409 PATCH_ENABLED` enquanto o patch estiver disponível (obriga desativar antes — o para de servir precede a remoção);
2. remove os elementos do rascunho **e** do catálogo publicado (iOS para de exibir após sync) e incrementa `publishedVersion`;
3. marca `deletedAt` (arquivado) — **resources, versões e arquivos no storage são todos preservados e restauráveis**;
4. reporta `recentDownloads` (48h) como evidência de uso ativo em dispositivos.

### 4.4 Publicação no catálogo (a associação que estava perdida)

O backend antigo publicava elementos **sem** `resourceId` → o iOS usava `elemId` (ex.: `elem-1`) → download `404`. Agora `publish`:
- seleciona o **recurso mais novo** do patch, grava elemento com `id = resourceId = Resource.id`, `type: 'action'` (único tipo que o iOS executa), `enabled` = disponibilidade e `version` espelhada;
- grava em **rascunho e publicado**, criando a aba `patches` se não existir;
- incrementa `publishedVersion` → dispositivos ressincronizam (poll 30s + refetch ao ativar).

**Cadeia preservada:** o editor do painel salva via `appConfigSchema` (agora aceita `resourceId`) e usa spread nas edições → o vínculo sobrevive a edições posteriores; `ConfigService.publish()` copia rascunho→publicado com deep-copy.

### 4.5 Painel web (`PatchesView` reescrito)

Antes: lista vinda do `/bootstrap` (desativados **sumiam**), "Replace file" criava Resource **duplicado**, delete destruía histórico e deixava arquivos órfãos.
Agora: lista admin completa (ativos + arquivados), colunas de **disponibilidade** e **versão**, modal de detalhe com **histórico de versões** (versão/data/tamanho/SHA-256/notes), ações **Publish / Enable-Disable / Edit / Remove / Restore**, substituição via `uploadResourceVersion` (nova versão, histórico preservado) e criação com primeiro pacote. `deleteFeature` agora reporta versões preservadas, remoção do catálogo e downloads recentes (48h).

---

## 5. Etapa 4 — Catálogo dinâmico no iOS (`ZrokPublishedTabsView.swift`)

Contrato confirmado: `GET /config/published` → `{version, config:{tabs…}}` (o `getPublished` do backend já retornava assim); persistência **já existia** (UserDefaults + poll periódico + refetch). Alterações (4 pontos, revisadas manualmente — ver §8):

1. elemento lê `version` do catálogo e exibe **badge `v<x.y.z>`**;
2. `enabled: false` exibe **badge `Indisponível`** e desabilita o botão Executar/Restaurar (`.disabled(loading || !defaultEnabled)`);
3. `resourceId` continua com fallback `?? elemId`, agora com `version: String? = nil` na assinatura (default = compatível com os demais call sites);
4. **Os cinco grupos existentes não foram tocados** (`SwagFunctionsView.swift` intocado) e nenhum executor genérico foi inventado — apenas o tipo `action`, que o iOS já executa de fato.

---

## 6. Etapa 5 — Substituição real (evidências)

Cadeia comprovada no servidor (PostgreSQL local + HTTP real + filesystem):

1. **Replace:** `POST /admin/resource/:id/version` cria `1.1.0`, preserva `1.0.0`, atualiza metadados "mais recente" do recurso e **ambos os arquivos permanecem** no storage.
2. **Duplicata:** rótulo repetido → `409`, histórico nunca reescrito (2 versões intactas).
3. **Download:** `POST /client/resource/:id/download` (licença real criada no teste) devolveu o arquivo cujo **SHA-256 == hash da v2** e ≠ v1, contendo o payload da v2 e não o da v1 → **a substituição chega à API de download**.
4. **Integridade:** o controller confere SHA-256 do arquivo em disco antes de servir; download audita `RESOURCE_DOWNLOADED`.
5. **Disponibilidade:** `enabled=false` → `404` no download e patch some do `/bootstrap`.

**Limites honestos:** a aplicação do `.3105` **dentro do iPhone** (codec Swift, transação, escrita no alvo) não pôde ser executada aqui (sem `swiftc`/`xcodebuild`/dispositivo) — permanece **não comprovado**, como já era antes desta missão.

---

## 7. Etapa 6 — Renomear / substituir / remover (painel)

- **Renomear:** `PUT /admin/feature/:id` com whitelist → nome novo, **mesmo ID permanente** (teste 10); injeção de `id`/`deletedAt` rejeitada pelo schema estrito.
- **Substituir:** no painel, "Replace .3105" → `uploadResourceVersion` (nova versão, histórico no modal); sem recurso ainda → primeiro upload cria o recurso.
- **Remover:** botão Remove → `DELETE` → bloqueado se ativo (o painel oferece desativar e remover), senão arquiva com relatório (versões preservadas, removido do catálogo, downloads 48h) → seção "Removed patches (archived)" com **Restore**.

---

## 8. Etapa 7 — Testes e classificação de evidência

### 8.1 Nova suíte: `backend/src/tests/patch_lifecycle.test.ts` (10 testes, integração REAL)

Não são mocks: PostgreSQL local real, app Express real via supertest, filesystem real, licença real.

| # | Teste | Evidência |
|---|---|---|
| 1 | v1 persistida com magic bytes | DB + disco |
| 2 | **replace via HTTP** → nova versão, histórico preservado, 2 arquivos no disco | HTTP + DB + fs |
| 3 | versão duplicata → **409**, nada reescrito | HTTP + DB |
| 4 | **download serve a versão nova** (SHA-256 == v2, payload v2, ≠ v1) + auditoria | HTTP + licença real |
| 5 | **publish** vincula `resourceId`+`version`+`type=action` em rascunho e publicado; **round-trip zod não perde `resourceId`** | HTTP + zod |
| 6 | disponibilidade off → some do catálogo, elemento `enabled=false`, download **404** | serviço + HTTP |
| 7 | remoção com patch ativo → **409 PATCH_ENABLED** | HTTP |
| 8 | remoção segura → arquivado, 1 recurso + 2 versões + 2 arquivos **intactos**, fora do catálogo nos dois lados, `recentDownloads ≥ 1`, detalhe ainda acessível | HTTP + DB + fs |
| 9 | **restore** → volta à lista admin (continua desativado — decisão independente) | HTTP + serviço |
| 10 | **rename** mantém ID; whitelist rejeita forja; update parcial válido passa | serviço + schema |

`afterAll` restaura o `AppConfig` compartilhado ao estado original e remove dados/licença/arquivos de teste.

### 8.2 Classificação por funcionalidade

| Funcionalidade | Tipo de teste | Status |
|---|---|---|
| Upload/validação `.3105`, codec, licenças, etc. (pré-existente) | integração real (137 testes) | **comprovado** (137/137 mantidos) |
| Substituição → nova versão → download da versão nova | integração real HTTP+DB+fs | **comprovado** (10 novos) |
| Publicação com `resourceId`, disponibilidade, remoção segura, restore, rename | integração real HTTP+DB | **comprovado** |
| Painel web (compilação/imports/tipos) | `tsc -b` + `vite build` + `oxlint` | **comprovado** — *sem testes automatizados de UI: não há runner no projeto e instalar dependências é proibido; interações clicáveis não foram automatizadas* |
| iOS: exibição de versão/Indisponível/guarda | **revisão manual** de código (chaves/parênteses balanceados, call site único, default na assinatura) | **não comprovado** — sem `swiftc`/`xcodebuild` neste ambiente |
| iOS: baixar/aplicar `.3105 no iPhone` | — | **não comprovado** (pré-existente, exige dispositivo) |
| Cinco grupos intactos | revisão (`SwagFunctionsView.swift` intocado) | intactos por construção |

**Falhas pré-existentes não omitidas:** `oxlint` emite warnings já existentes em outros views (`ResourcesView`, `FeaturesView`, `CategoriesView`, `AppEditorView` — padrões `set-state-in-effect`/`exhaustive-deps`); `PatchesView` repete a mesma classe de warning dos demais views. Nenhum é erro de build (`lint exit 0`).

---

## 9. Etapa 8 — Verificação completa (comandos e resultados)

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` (backend) | **0 erros** |
| `npm test` (backend) | **147/147, 10 suítes** (baseline 137 preservada + 10 novos) |
| `npx prisma validate` | schema **válido** |
| `npx prisma migrate diff --from-url … --to-schema-datamodel …` | **vazio** (schema == banco local) |
| `npx prisma migrate deploy` | 3 migrações aplicadas (`0_init`, `…_feature_deleted_at`, `…_resource_version_unique`) |
| `npx prisma generate` | cliente regenerado |
| `cd web && npm run build` (`tsc -b && vite build`) | **OK** (0 erros; 275 kB bundle) |
| `cd web && npm run lint` (`oxlint`) | **exit 0** (apenas warnings pré-existentes) |
| `sha256sum -c SHA256SUMS.txt` (backup final) | **todos conferem** |
| Swift | **não compilado** — revisão manual (limitação do ambiente) |

---

## 10. Pendências e riscos conhecidos

1. **Produção (Render):** as migrações foram aplicadas **apenas localmente** (proibido nesta missão). O histórico do projeto usa `db push`; antes do próximo deploy é preciso decidir o fluxo (`migrate deploy` + baseline `0_init` registrado vs `db push`) — o `0_init` já permite `migrate resolve --applied` no banco de produção se esse caminho for escolhido.
2. **iOS não compilado/testado** — alterações revisadas manualmente apenas; exige build Xcode/dispositivo.
3. **UI web sem testes automatizados** — sem runner no projeto (instalação proibida); verificação via build/lint + testes HTTP das mesmas rotas que a UI chama.
4. **Recursos duplicados legados** — o fluxo antigo de upload cria um `Resource` novo por upload; `publish` escolhe o mais recente; consolidar duplicatas fica para missão futura.
5. **Cache iOS do catálogo** — dispositivos só veem mudanças no próximo poll (30s)/refetch; remoção/disponibilidade não é instantânea no aparelho.
6. **Interação entre suítes de teste:** `license.test.ts` limpa `auditLog` no `beforeEach` em processo paralelo; `patch_lifecycle` recria a linha de auditoria logo antes de usá-la (janela de ms — passou em 2 execuções completas). Se flakar no futuro, isolar em `--runInBand`.
7. **Holograma/Referência** seguem sem arquivos/wiring (constatação da Missão 10, não alterada aqui).

---

## 11. Backups

- Snapshot pré-Gemini preservado: `/home/guest/Zrok-backups/missao-13-20261210/repo_snapshot/` (inalterado).
- **Backup incremental novo** (pendência da Etapa 1 — registrar SHA256): `/home/guest/Zrok-backups/missao-13-20261210/final_source_20261210/` com os **15 arquivos-fonte** alterados nesta missão (inclui `prisma/migrations/`) + `SHA256SUMS.txt` verificado (`sha256sum -c` → todos conferem).
- Backups das Missões 8/10/11 e branch `backup/pre-missao-8-2026-12-10`: **intactos**.

## 12. Arquivos alterados nesta missão

| Arquivo | Alteração |
|---|---|
| `backend/prisma/schema.prisma` | `Feature.deletedAt`; `ResourceVersion @@unique([resourceId, version])` |
| `backend/prisma/migrations/` (novo) | `0_init` (baseline), `20261210190000_feature_deleted_at`, `20261210200000_resource_version_unique`, `migration_lock.toml` |
| `backend/src/utils/validation.ts` | `resourceVersionSchema`, `featureUpdateSchema` (strict), `resourceId`/`version` nos elementos do AppConfig |
| `backend/src/controllers/admin.controller.ts` | `addVersion` corrigido (validação→404→409→500/P2002); `AdminFeatureController` completo (list/get/update/delete/restore/publish) |
| `backend/src/controllers/api.controller.ts` | auditoria `RESOURCE_DOWNLOADED` no download |
| `backend/src/routes/api.routes.ts` | 4 rotas novas de gestão |
| `backend/src/services/data.service.ts` | `createVersion` reescrito; `serviceError`; `FeatureService.listForAdmin/getDetail/update/delete(segura)/restore`; `ConfigService.publishPatchElement/removePatchElements/syncPatchAvailability` |
| `backend/src/tests/patch_lifecycle.test.ts` (novo) | 10 testes de integração real |
| `ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift` | badge de versão, badge Indisponível + botão desabilitado, parâmetro `version` |
| `web/src/components/views/PatchesView.tsx` | reescrito (lista admin, detalhe/versões, publish, disponibilidade, remover/restaurar, replace por versão) |
| `web/src/services/api.ts` | `getFeatures`, `getFeatureDetail`, `restoreFeature`, `publishPatch`; `deleteFeature` com retorno detalhado |
| `web/src/types/index.ts` | `Feature.deletedAt` |

## 13. Conformidade

- ❌ nenhum `git commit`, `push`, `reset`, `clean` ou checkout destrutivo — branch/commit inalterados.
- ❌ nenhuma migração em produção; ❌ alterações em Render/Supabase/Telegram/GitHub.
- ❌ nenhuma instalação de dependências; ❌ exposição de credenciais.
- ❌ bundle ID (`com.apple.mobile.MobileHouseArrest`) e display name (`Zrok External`) intactos.
- ❌ backups anteriores e modificações prévias preservados.
- ✅ nenhuma funcionalidade declarada como funcionando sem evidência executada — tudo que não pôde ser executado aqui está marcado como **não comprovado**.
