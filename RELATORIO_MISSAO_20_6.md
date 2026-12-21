# RELATORIO — Missão 20.6: Auditoria do Site Administrativo de Publicação de Patches (diagnóstico, sem alterações)

**Data:** 19/12/2026 · **Classificação final: APROVADO COM RESSALVAS**

> Escopo desta missão: **apenas diagnóstico e testes**. Nenhum arquivo do projeto foi
> modificado, nenhum commit/push realizado, nenhum dado de produção alterado, nenhum
> patch destinado a jogos foi executado ou modificado. Correções ficam pendentes de
> autorização para missão própria.

---

## 1. Preservação (Etapa 1) — confirmada

| Verificação | Evidência |
|---|---|
| Branch | `build/missao-19-ipa` (`git rev-parse --abbrev-ref HEAD`) |
| HEAD | `8b93c9c` — idêntico ao estado da Missão 20.5 |
| Estado Git | 12 entradas não commitadas **antes** desta missão (4 M + 7 ?? + relatórios 20.x), todas **inalteradas** |
| Alterações desta missão | Somente a **criação** deste relatório (`RELATORIO_MISSAO_20_6.md`, novo não rastreado) |
| Commits/push | 0 |
| Banco de produção (Supabase) | nenhum acesso de escrita; apenas leituras de diagnóstico em missões anteriores |
| Migrations / Render / .env / schema.prisma | intocados |
| Segredos | nenhum impresso (URLs e credenciais mascaradas) |

---

## 2. Arquitetura do site administrativo

### 2.1 Frontend — `web/` (React 18 + TypeScript + Vite + Vitest)

| Camada | Arquivo | Papel |
|---|---|---|
| Roteamento | `web/src/App.tsx` (61 l.) | Estado único de aba (`TabType`), sem router — navegação por estado |
| Menu | `web/src/components/Sidebar.tsx` | 6 abas: Dashboard · Gestão de HS · Patches .3105 · Categorias · **Catálogo iOS** · Configurações |
| Título | `web/src/components/Header.tsx:12-15` | Espelho PT-BR das abas |
| API | `web/src/services/api.ts` (285 l.) | `apiRequest` com Bearer token (`zrok_admin_token`), 25 funções |
| Validação de arquivo | `web/src/utils/format.ts:44-68` | `validatePatchFile`: extensão `.3105`, ≤10 MB, magic bytes `3105PATCH\0` |
| Views de publicação | `PatchesView.tsx` (705 l.), `ResourcesView.tsx` (391 l.), `AppEditorView.tsx` (1159 l.) | ver §3 e §7 |
| Views auxiliares | `DashboardView.tsx` (247 l.), `CategoriesView.tsx` (236 l.), `SettingsView.tsx` (107 l.) | leitura de estado + categorias + saúde |
| **Componentes órfãos** | `FeaturesView.tsx` (179 l.), `LicenseKeysView.tsx` (105 l.) | **não importados em lugar nenhum** — código morto (grep: 0 imports) |

### 2.2 Backend — `backend/` (Node + Express + Prisma + Zod)

- **Rotas:** `backend/src/routes/api.routes.ts` (52 l.) — 6 rotas públicas/limitadas antes do
  `router.use(authMiddleware, adminMiddleware, adminRateLimiter)` (linha 22) + 18 rotas admin.
- **Controllers:** `admin.controller.ts` (526 l.) · `api.controller.ts` (194 l.).
- **Serviços:** `data.service.ts` (844 l., `FeatureService/ResourceService/StorageService/ConfigService/CategoryService`).
- **Validação:** `utils/validation.ts` — schemas Zod, incl. `appConfigSchema` (84-136) com guarda de contrato
  *"action exige resourceId"* (113-120).
- **Limites:** multer `memoryStorage` com `MAX_UPLOAD_SIZE` (default 10 MB) — `admin.controller.ts:16-27`.

### 2.3 Banco (Prisma) e armazenamento

- **`Resource`** (`schema.prisma:100-114`): `featureId`, `filename`, `mimeType`, `fileSize`, **`sha256`**,
  `targetBundleId`, `targetRelativePath`, `targetFilename`.
- **`ResourceVersion`** (`schema.prisma:116-134`): `version`, `storageKey`, `fileSize`, `sha256`,
  `target*`, `releaseNotes?` + **`@@unique([resourceId, version])`** (garantia no banco, migração `20261210200000`).
- **`Feature`** (82-98): `enabled`, `status` (GREEN/YELLOW/RED), **`deletedAt?`** (arquivamento seguro).
- **`AppConfig`** (145-149): **uma única linha** `id='default'` com JSON contendo
  `draft`, `published`, `publishedVersion`, `publishedAt`, `devices` (`data.service.ts:523-556`).
- **Armazenamento de arquivos:** `STORAGE_PATH` (env, default `./uploads`) — nome `crypto.randomUUID()`,
  gravação `.tmp` + `rename` com guarda anti path-traversal (`data.service.ts:190-211`).
  Local: `backend/uploads/` com **3 fixtures de teste inofensivos** (27/53/82 B, todos com magic bytes corretos:
  `{"httpTest":true}`, `{"liveTest":…}`, `bplist00…`).

---

## 3. Fluxo ponta a ponta (frontend → backend → banco → armazenamento)

```
[1] Login           POST /auth/login → JWT (web/src/services/api.ts:48)
[2] Criar HS        POST /admin/feature  (Zod featureCreateSchema) → linha Feature
[3] Enviar patch    POST /admin/resource (multipart)
                      ├─ frontend: validatePatchFile (extensão/10MB/magic) — feedback imediato
                      ├─ backend: limite multer 10 MB → 400 (admin.controller.ts:289)
                      ├─ backend: magic bytes `3105PATCH\0` (10 B) → 400 (:302-305)
                      ├─ Zod resourceCreateSchema (featureId uuid, targetRelativePath sem '..',
                      │   targetFilename nome limpo) (validation.ts:25-39)
                      ├─ StorageService.saveFile → STORAGE_PATH/<uuid>  (data.service.ts:208)
                      └─ transação: Resource + ResourceVersion('1.0.0'); falha no DB → apaga o arquivo
[4] Nova versão     POST /admin/resource/:id/version
                      ├─ Zod resourceVersionSchema (version opcional X.Y.Z, releaseNotes)
                      ├─ magic bytes + saveFile (arquivo anterior preservado)
                      └─ createVersion: pré-checagem + checagem na transação + @@unique no banco
                         (duplicata → 409 `Version already exists`; P2002 → 409) (data.service.ts:374-459)
[5] Publicar        POST /admin/patch/:featureId/publish (admin.controller.ts:163-251)
                      ├─ getDetail: 404 sem feature · 409 se deletedAt · 409 sem resource · 409 sem version
                      ├─ escolhe recurso/versão mais recentes
                      ├─ VERIFICA arquivo no disco + recomputa SHA-256 → divergência = 500 (bLOQUEIA publicação)
                      ├─ ConfigService.publishPatchElement → upsert elemento em draft E published
                      │   (id = resourceId, type:'action', sha256, version, status, targetBundleId)
                      └─ publishedVersion++ e publishedAt=now (sempre)
[6] iOS consulta    GET /config/published (PÚBLICO, sem auth, sem rate limit — routes:17)
                      → { version: publishedVersion||1, publishedAt, config: published }
                      → RemoteAppConfigSyncService valida (152-162), cacheia, ZrokPublishedTabsView renderiza
[7] iOS baixa       POST /client/resource/:id/download {key, deviceIdentifier} (30 req/min/IP)
                      ├─ licença/device/IP validados → 401/403/409 tipados
                      ├─ gates: deletedAt/!enabled/!category.enabled → 404 · status RED → 409
                      ├─ arquivo existe + SHA-256 re-verificado → 500 INTEGRITY_ERROR
                      └─ iOS re-verifica SHA-256 dos bytes → PatchPackageCodec (magic + AES-256-GCM
                         + digests por arquivo) → DevicePatchService apply/restore
[8] Despublicar     POST /admin/patch/:featureId/unpublish
                      → remove elementos de draft E published (removePatchElements) e bumpa versão
                      → NÃO apaga arquivo, resource, version nem feature
[9] Estado          GET /config/published consumido pelo painel (badge "Publicado" por resourceId)
    publicado         em PatchesView:84-90, DashboardView:56-71, SettingsView:25-28
[10] Sync de aparelhos POST /device/sync-status → AppConfig.devices → aba "iOS Sync Status" (editor)
```

---

## 4. Auditoria das 9 capacidades — implementado × visual

| # | Capacidade | Veredito | Evidências |
|---|---|---|---|
| 1 | **Listar recursos** | ✅ **IMPLEMENTADO** | `GET /admin/resource` (`routes:41`) · `ResourcesView` renderiza tabela real (arquivo, bundle, versão, SHA-256 truncado) a partir da resposta do servidor |
| 2 | **Criar recurso** | ✅ **IMPLEMENTADO** | `POST /admin/resource` (`routes:39`) → `admin.controller.ts:287-339` → `ResourceService.create` (transação Resource+ResourceVersion, rollback de arquivo em falha) |
| 3 | **Enviar patch** | ✅ **IMPLEMENTADO** | Mesmo endpoint acima; frontend `PatchesView.handleSave:127-199` (cria HS + upload) e `ResourcesView.handleUpload:70-105` enviam `FormData` real |
| 4 | **Validar formato/integridade** | ✅ **IMPLEMENTADO (com ressalva de extensão)** | Servidor: magic bytes `3105PATCH\0` sempre (`admin.controller.ts:302-305`), limite 10 MB, SHA-256 calculado no save (`data.service.ts:208`), **re-verificado no publish** (`:218-225`) e **no download** (`api.controller.ts:163-167`), e de novo no iOS. **Ressalva:** o servidor **não** checa a extensão `.3105` (só o frontend, `format.ts:50-52`) — os magic bytes são a autoridade, mas a divergência existe e é documentada nos próprios comentários do frontend (`format.ts:4-8`) |
| 5 | **Criar versão** | ✅ **IMPLEMENTADO** | `POST /admin/resource/:id/version` (`routes:40`) → `data.service.ts:374-459`: versão explícita `X.Y.Z` (Zod) ou auto `1.{n}.0`, unicidade em 3 camadas (pré-checagem, transação, `@@unique` no banco), P2002→409 |
| 6 | **Publicar** | ✅ **IMPLEMENTADO** | `admin.controller.ts:163-251` + `data.service.ts:624-701`: grava em draft **e** published, bumpa `publishedVersion`; bloqueia publicação se arquivo ausente/corrompido (500 antes de tocar no catálogo) |
| 7 | **Atualizar publicação** | ✅ **IMPLEMENTADO (com ressalva operacional)** | (a) nova versão + **re-publicar** → upsert do mesmo elemento (histórico preservado) — teste `missao14_contract.test.ts:402-439`; (b) `FeatureService.update` → `syncPatchMetadata` (`data.service.ts:74-82,750-789`) e `CategoryService.update` → `syncCategoryAvailability` (`:802-843`) propagam `enabled`/metadados ao catálogo. **Ressalva (High):** o upload de nova versão **sozinho não atualiza o catálogo** — exige re-publicação explícita; até lá o elemento publicado segue com `sha256`/`version` antigos e o iOS rejeita o download por integridade (`RELATORIO_CATALOGO_DINAMICO_17_1.md` §4.4; `ZrokPatchDownloadManager.swift:239-247`) |
| 8 | **Consultar estado publicado** | ✅ **IMPLEMENTADO** | `GET /config/published` (`routes:17`, antes do middleware de auth = público) → `admin.controller.ts:499-510` retorna **só** o slice `published` (`draft` e `devices` não vazam); consumido por 3 views do painel |
| 9 | **Despublicar/substituir** | ✅ **IMPLEMENTADO (sem endpoint de rollback)** | Despublicar: `POST .../unpublish` (`:261-283` → `removePatchElements` `data.service.ts:708-739`) remove de draft+published e bumpa; arquivar (`FeatureService.delete:97-129`) também remove do catálogo e só **marca** `deletedAt` (restaurável). Substituir = `addVersion` + re-publish (nenhum arquivo antigo é apagado). **Não existe** endpoint de "voltar para versão anterior" nem de despublicar uma versão isolada |

**Nenhuma das 9 capacidades é meramente visual.** Toda botão do painel chama endpoint real
com persistência em banco/armazenamento; não há handler vazio, rota comentada ou stub
(grep `TODO|FIXME|not implemented` em `src/`: 0 ocorrências relevantes nos fluxos auditados).

---

## 5. Integração iOS (`DevicePatchService`, `PatchPackageCodec`, `.3105`)

### 5.1 Contrato consumido

- **`GET /config/published`** (`RemoteAppConfigSyncService.swift:123-162`, GET puro, sem auth):
  exige `version: Int`, `config.tabs[]` (`id,name,elements[]`) e `config.theme`; cada elemento
  exige `id,name,type,enabled,order` — **rejeição total do payload** se qualquer campo faltar.
  Campos opcionais lidos: `description, icon, resourceId, version, status, sha256, targetBundleId`,
  `order` (ordenação, `:191-214`), `hero.{title,subtitle}`, cores do tema.
  **Bate com o backend** (`admin.controller.ts:499-510` + `validation.ts:84-136`).
- **Identificadores:** `resourceId` (UUID) é a chave de persistência no app
  (`ZrokPublishedProjectID_<resourceId>`, `ZrokPublishedVersion_<resourceId>` —
  `ZrokPublishedTabsView.swift:258-259,635-645`); no backend o elemento publicado tem
  `id == resourceId == resource.id` (`data.service.ts:642`). Versão do catálogo = `version` raiz
  (`Int`, reportado em `POST /device/sync-status` como `syncedVersion`).
- **Formato `.3105` (`PatchPackageCodec.swift`):** magic **exatamente 10 bytes `3105PATCH\0`** (`:7,369-374`)
  + envelope *binary plist* (`schemaVersion` 1–3, `packageID`, chaves AES-256-**GCM**, AAD
  `"3105PATCH/v{v}/payload/{uuid}"`, PBKDF2-HMAC-SHA256 para pacotes com senha, `keyFingerprint = SHA256(key)`).
  Cada arquivo substituído tem digest SHA-256 no payload (`replacementDigests`) re-verificado no decode (`:294-302`).
- **Download:** `POST {base}/client/resource/{id}/download` com `{key, deviceIdentifier}` no corpo
  (chave da Keychain + identifierForVendor, `ZrokPatchDownloadManager.swift:103-117`) — casa com
  `routes:19` e com `api.controller.ts:114-121`. **SHA-256 do arquivo inteiro verificado antes do decode**
  (`:239-247`) e re-verificado a cada reuso do cache (`:201-210`).
- **`DevicePatchService.swift` (97 l.):** somente `apply`/`restore` — **sem rede**, sem download;
  o caminho de rede é `ZrokPatchDownloadManager` (não confundir).

### 5.2 Tratamento de falhas — degradação graciosa (sem crash)

| Situação | Comportamento iOS | Evidência |
|---|---|---|
| Versão/recursos indisponíveis (404/409 `PATCH_IN_DEVELOPMENT`/500 storage) | `.notAvailable` com mensagem amigável; sessão de licença preservada | `ZrokPatchDownloadManager.swift:157-172` |
| Recurso despublicado/removido | Elemento some do JSON; patches já aplicados aparecem em "REMOVIDOS DO CATÁLOGO" com Restaurar (varredura de órfãos por `resourceId`) | `ZrokPublishedTabsView.swift:16-25,185-227,357-387` |
| `enabled=false` / YELLOW / RED | Badge "Indisponível"/"Em manutenção"/"Em desenvolvimento"; execução bloqueada no app | `ZrokPublishedTabsView.swift:490,523-533,583-589` |
| Falha de rede/JSON inválido no catálogo | **Mantém último cache válido** + banner "Falha de sincronização"; cache re-validado ao carregar | `RemoteAppConfigSyncService.swift:137-172,284-302` |
| SHA-256 divergente | Bytes descartados → `.integrityCheckFailed` (**falha segura**, mas usuário fica travado até re-publicar) | `ZrokPatchDownloadManager.swift:239-247` |
| Licença revogada/expirada | Sessão descartada; `PAUSED`/`DEVICE_LIMIT` mantêm sessão | `:145-156` |

### 5.3 Riscos de incompatibilidade backend ↔ iOS

| Risco | iOS | Backend | Severidade |
|---|---|---|---|
| **Catálogo desatualizado após re-upload sem re-publicar** | valida `sha256` do elemento publicado | download serve sempre a **mais recente** (`api.controller.ts:127,145`); `addVersion` não re-publica | **Alta** (trava atualização até re-publicar; falha segura) |
| `version` raiz precisa ser `Int` JSON | rejeita o payload inteiro se string (`:154`) | `publishedVersion\|\|1` é número hoje, mas o campo é JSON livre dentro da linha única | Média (catálogo silenciosamente obsoleto → cache) |
| `config.theme`/`tabs` obrigatórios, `elements[].order` Int obrigatório | rejeição **all-or-nothing** (`:156-157,245-247`) | `published \|\| {}` pode ser `{}` em linha legada (`admin.controller.ts:505`) | Média (linha vazia/legada derruba o catálogo) |
| `icon` de aba | aba é pulada **silenciosamente** se sem `icon` | Zod exige `icon` (`validation.ts:88`) | Baixa (perda silenciosa de aba só em snapshot antigo) |
| `version` do elemento | aceita String **ou** Int (defensivo, `:146`) | `z.string().max(32)` | Nenhuma |
| Element `id` × `resourceId` divergentes em rascunhos editados à mão | UI usa `id`, persistência usa `resourceId` (`:256-257,338-345`) | auto-publicado define `id == resourceId` | Baixa (colisão de receipts se dois elementos dividirem o mesmo `resourceId`) |
| `sha256` opcional no elemento | pula verificação de transporte se ausente (`:239`) | publica `sha256` só se presente (`data.service.ts:655`) | Baixa |
| `/bootstrap` | **não é consumido pelo iOS** (0 ocorrências em Swift) — só o painel web usa | sanitiza `storageKey` (`api.controller.ts:88-108`) | N/A |

**Documentação × código:** `RELATORIO_CONTRATO_CATALOGO_17_2.md` e `RELATORIO_IOS_MISSAO_17.md`
**batem com o código**; `RELATORIO_CATALOGO_DINAMICO_17_1.md` está **parcialmente desatualizado**
(afirma que `order` não é consumido — hoje é, desde a 17.2).

---

## 6. Testes executados (Etapa 5)

| Suíte | Comando | Resultado | Ambiente |
|---|---|---|---|
| Backend | `cd backend && npm test` | **255/255 PASS · 19/19 suítes · 33,4 s** | ver abaixo |
| Frontend web | `cd web && npm test` (Vitest) | **29/29 PASS · 2 arquivos · 6,0 s** | jsdom |

**Como o ambiente de teste é isolado (nunca toca produção):**
- `src/tests/setup.ts:5-17` define `DATABASE_URL` dummy e **`STORAGE_PATH=/tmp/opencode/zrok-test-storage`**;
  a maioria dos arquivos registra `jest.mock('@prisma/client')` (mock por arquivo — `mocks.ts`).
- `live_integration_flow.test.ts` e `real_integration_validation.test.ts` usam o Prisma **real**, porém
  apontam para o **Docker `postgres:15-alpine` local** (`116a10d241dd`, porta 5432, banco `zrokdb` —
  91 features de dev, isolado do Supabase de produção) e limpam os dados criados no `afterAll`.
- As linhas `ECONNREFUSED 127.0.0.1:5432` vistas na saída são **mock deliberado** de um teste de
  vazamento de erro (`missao19_3_contract.test.ts:139` — garante que erro de banco nunca vaza na API).
- Storage de testes esvaziado a cada execução (`setup.ts:26-35`); fixtures em `backend/uploads/`
  (3 arquivos, todos com magic bytes válidos) são inofensivos.
- **Nada foi enviado à produção.** O backend local (porta 3000) **não estava rodando** e não foi
  iniciado; **HTTP 200 não foi usado como prova** — a verificação foi estática (código) + suítes automatizadas.

---

## 7. Aba "Catálogos" (rótulo real: **"Catálogo iOS"**)

**Por que existe:** nasceu no commit `354ce23` (17/10/2026, *"Update ZROK backend and deployment"*,
+1132 linhas) como **"App Layout Editor"** — editor visual do `AppConfig` (as abas/elementos que o app
iOS renderiza) com simulador de iPhone, publicação e status de sincronização. Foi renomeada para
**"Catálogo iOS"** na Missão 19 (`93c4e66`, `Sidebar.tsx`).

**Componente e endpoints:**
- `web/src/components/views/AppEditorView.tsx` (1159 l.): 3 colunas (editor · simulador ao vivo ·
  propriedades), seções Tabs/Functions, Hero, Theme e **iOS Sync Status**; guardas de contrato no
  cliente (elemento `action` sem `resourceId` é bloqueado — `:320-329`).
- Endpoints: `GET /admin/config` · `PUT /admin/config/draft` (Zod `appConfigSchema`, `admin.controller.ts:482-489`)
  · `POST /admin/config/publish` (copia `draft → published` + bump, `data.service.ts:571-…`);
  a seção de aparelhos lê `devices` do `GET /admin/config`, alimentados por `POST /device/sync-status`.

**Função real:** **real, não visual** — valida, persiste e publica; o backend rejeita rascunhos que
violo o contrato (`action` sem `resourceId`).

**Duplicação de escopo (investigada, nada removido):** há **duas interfaces gravando na mesma
`AppConfig` (linha única)**:
1. **Gestão de HS** (`PatchesView`): "Publicar"/"Despublicar" → `publishPatchElement`/`removePatchElements`
   (mudam draft+published e bumpam `publishedVersion`).
2. **Catálogo iOS** (`AppEditorView`): "Salvar Rascunho"/"Publicar Alterações" → `saveDraft`/`publish`
   (podem editar ou **apagar** elementos que o fluxo 1 publicou, por exemplo removendo uma ação
   publicada — um caminho de "despublicar" alternativo, fora do botão oficial).

Não há conflito de dados (um único serviço `ConfigService` e uma única linha), e o badge "Publicado"
do painel deriva de `GET /config/published`, refletindo mudanças dos dois lados. Porém o **escopo
funcional se sobrepõe**: os dois fluxos publicam/bumpam a mesma versão, e edições manuais no editor
podem quebrar elementos publicados sem passar pelo fluxo de gestão (ex.: trocar `type` de um elemento
`action`). **Recomendação (para missão de correção, não aplicada aqui):** definir qual interface é a
dona da estrutura do catálogo e restringir a outra a leitura, ou vincular a edição de elementos com
`resourceId` exclusivamente ao fluxo de gestão de HS.

---

## 8. Problemas e falhas encontrados (sem correção — aguardando autorização)

| # | Problema | Onde | Severidade |
|---|---|---|---|
| P1 | Re-upload sem re-publicar deixa `sha256`/`version` antigos no catálogo → iOS rejeita o download (`integrityCheckFailed`) até o operador re-publicar | `data.service.ts:356-373` × `api.controller.ts:145` × `ZrokPatchDownloadManager.swift:239-247` | **Alta** (falha segura, mas operação travada) |
| P2 | Servidor não valida extensão `.3105` (só magic bytes); frontend é mais estrito — divergência documentada mas real | `admin.controller.ts:302-305` × `format.ts:50-52` | Média-baixa |
| P3 | Download por id **não verifica estado de publicação** — recurso despublicado mas `enabled` continua baixável com licença válida (o iOS não o oferece, mas o endpoint não bloqueia) | `api.controller.ts:111-193` (sem leitura de `AppConfig`) | Média |
| P4 | `GET /config/published` público **sem rate limit** (iOS faz poll a cada 30 s; superfície de abuso) | `routes:17` | Média-baixa |
| P5 | `AppConfig` linha única com JSON — `saveDraft` × `publish` × `publishPatchElement` concorrentes = último-escritor-ganha, sem lock/versão otimista | `data.service.ts:559-701` | Média |
| P6 | Rejeição **all-or-nothing** do catálogo no iOS: 1 elemento sem `order` ou linha `published={}` derruba o payload inteiro (cai para cache) | `RemoteAppConfigSyncService.swift:156-157,245-247` | Média |
| P7 | `version` raiz precisa ser `Int` JSON; valor string no JSON da linha derruba o catálogo silenciosamente | `RemoteAppConfigSyncService.swift:154` | Média |
| P8 | Duas abas gravando a mesma configuração (escopo duplicado, ver §7) | `PatchesView` × `AppEditorView` | Média |
| P9 | Componentes órfãos no frontend: `FeaturesView.tsx`, `LicenseKeysView.tsx` (0 imports — código morto) | `web/src/components/views/` | Baixa |
| P10 | Sem endpoint de rollback para versão anterior de um `ResourceVersion` | `data.service.ts` (não existe) | Baixa (limitação de escopo) |
| P11 | `icon` de aba exigido pelo backend mas não validado pelo iOS → aba pulada silenciosamente em snapshots antigos | `validation.ts:88` × `RemoteAppConfigSyncService.swift:221-251` | Baixa |
| P12 | Dois elementos publicados dividindo o mesmo `resourceId` colidiriam nas chaves de receipt do iOS | `ZrokPublishedTabsView.swift:635-645` | Baixa |
| P13 | Relatório `RELATORIO_CATALOGO_DINAMICO_17_1.md` §2 desatualizado (`order` hoje é consumido) | doc | Informativa |

**Nenhum TODO/stub/handler vazio** nos fluxos de publicação (grep negativo). **Nenhuma alteração foi feita.**

---

## 9. Evidências por conclusão

| Conclusão | Evidência-chave |
|---|---|
| Preservação | `git status` = 12 entradas antes → 13 depois (só o relatório novo); HEAD `8b93c9c` inalterado; 0 commits |
| Arquitetura mapeada | §2 (arquivos + linhas) |
| Fluxo completo | §3 (10 etapas frontend→backend→banco→armazenamento com file:line) |
| 9 capacidades implementadas | §4 (tabela com endpoints, controllers, services, testes `missao14_contract`/`patch_lifecycle`/`catalog_states`) |
| Integração iOS compatível | §5 (contrato `RemoteAppConfigSyncService:152-162` == `validation.ts:84-136`; SHA-256 no download `:239-247`; degradação graciosa) |
| Testes | §6: backend **255/255**, web **29/29**, banco isolado Docker `zrokdb` + storage `/tmp/opencode/zrok-test-storage` |
| Aba Catálogos | §7: origem `354ce23`, componente `AppEditorView.tsx`, endpoints `/admin/config*`, função real + duplicação de escopo |
| Sem tocar em jogos | nenhum `.3105` executado ou modificado; apenas fixtures de teste lidos (`xxd` somente-leitura) |
| Sem tocar em produção | nenhuma escrita Supabase/Render; testes apontam para Docker local; backend de produção (Render) não foi chamado |

---

## 10. Classificação

# ✅ APROVADO COM RESSALVAS

**Motivo:** as 9 capacidades de publicação estão **realmente implementadas** (persistência em banco,
validação de integridade em 3 pontos — upload, publicação e download —, versionamento com unicidade
garantida pelo banco, despublicar/substituir funcionais), o contrato iOS bate com o backend, e as
suítes de teste passam integralmente (255 backend + 29 web) em ambiente isolado.

**Ressalvas que motivam a classificação (P1–P8):** armadilha operacional de versão desatualizada
sem re-publicação (Alta), download sem checar estado de publicação, superfície de configuração de
linha única sem concorrência controlada, endpoint público sem rate limit, divergência de validação
de extensão, rejeição all-or-nothing do catálogo no iOS, fragilidade do tipo `version` raiz, e
escopo duplicado entre "Gestão de HS" e "Catálogo iOS".

**Próximo passo:** aguardar autorização para missão de correção (proposta de escopo: P1 + P3 + P4 +
P5 + P7 + P8, com P2/P6/P9–P13 como melhorias opcionais).
