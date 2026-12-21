# Relatório — Diagnóstico e Preparação do Supabase Storage para os patches `.3105` (Zrok External)

**Data:** 20/12/2026 · **Missão:** diagnóstico e planejamento (somente leitura)
**Classificação final:** **APROVADO COM RESSALVAS**

---

## 0. Escopo e conformidade da missão

Esta missão **não** alterou código, banco, Storage, configurações do Supabase, variáveis do Render
não executou deploy, commit ou push, e não trocou de branch.

| Ação executada | Classificação |
|---|---|
| Leitura do repositório, docs e config local | permitido (somente leitura) |
| Instalação do plugin `opencode-supabase` em `~/.config/opencode/opencode.json` | **autorizado explicitamente pelo operador**; fora do repositório |
| Login OAuth oficial do Supabase (`opencode auth login supabase`) | **autorizado**; nenhuma credencial foi colada na conversa |
| `GET` somente-leitura na Management API e na Storage API | permitido (diagnóstico) |
| Criação/modificação de buckets, tabelas, uploads, variáveis do Render | **não executado** |
| Relatório em `docs/RELATORIO_DIAGNOSTICO_SUPABASE_STORAGE.md` | único artefato criado |

---

## 1. Estado atual do repositório (Etapa 1 — preservação)

| Item | Valor |
|---|---|
| Repositório | `/home/guest/Zrok-primeira-versão` (também é a raiz do repo) |
| Remote | `origin` → `https://github.com/Eduardoo1422/3105.git` |
| Branch atual (mantida) | `build/missao-19-ipa` |
| HEAD registrado | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` — *"Missão 19.3: guarda de validação antes do Prisma + sanitização de erros (backend/iOS) + testes e relatórios"* (18/12/2026 00:33 -0300) |
| Alterações pendentes | **58** entradas (`git status --porcelain`): modificados, deletados e não rastreados |
| Stash | nenhum |
| Branch trocada? | **não** |

**Arquivos não rastreados relevantes (preservados, não sobrescritos):**
`backend/src/services/storage/`, `backend/src/tests/fixtures/`,
`backend/src/tests/missao21_dynamic_catalog.test.ts`, `backend/src/tests/missao22_publication_flow.test.ts`,
`docs/STORAGE_PERSISTENTE_RENDER.md`, `docs/GUIA_HOMOLOGACAO_RENDER.md`, `docs/PLANO_FINAL_HOMOLOGACAO.md`,
`docs/ROTEIRO_HOMOLOGACAO_IOS.md`, `scripts/codec3105.py`, `scripts/ios_static_checks_missao21.sh`,
`scripts/ios_static_checks_missao22.sh`, `web/src/test/patches_flows.test.tsx`,
`web/src/test/patches_view.test.tsx` e relatórios `RELATORIO_MISSAO_20_*.md` … `RELATORIO_MISSAO_24.md`.

**Backups anteriores identificados e preservados (intocados):**

- `/home/guest/backups_missao_21/backup_missao_21_estado_atual_20261219.tar.gz` (75.811.994 B)
- `/home/guest/backups_missao_23/backup_missao_23_estado_atual_20261219.tar.gz` (75.848.826 B)
- `/home/guest/backups_missao_24/backup_missao_24_estado_atual_20261220.tar.gz` (75.865.429 B)
- `/home/guest/Zrok-backups/` — 31 diretórios (`missao-8-20261210` … `missao-19-3-20261218`)

---

## 2. Estado real do Supabase (Etapa 2 + 3)

### 2.1 Integração OpenCode

| Verificação | Resultado |
|---|---|
| Versão do OpenCode | `v2.4.5` |
| `opencode plugin list` (antes) | **nenhum plugin** — `opencode-supabase` não estava instalada |
| Pacote existente no npm | `opencode-supabase` **v0.6.1**, Apache-2.0, `supabase-community/opencode-supabase` (publicado 10/12/2026) |
| Instalação | **autorizada pelo operador** → `opencode plugin add opencode-supabase` (ok) |
| Autenticação | **OAuth oficial** via `opencode auth login supabase` → *"Connected to Supabase"*; nenhuma senha/token colado na conversa |
| `opencode auth list` (depois) | Google, OpenRouter, OpenRouter 2, **Supabase** |
| Credenciais no repo | nenhuma `SUPABASE_*` em `backend/.env`, `.env.example` ou código |
| Supabase CLI | **não instalado** |
| Atingibilidade de rede | `api.supabase.com` 404 (esperado) e `supabase.com` 200 — rede OK |

### 2.2 Organizações e projetos acessíveis

| Tipo | Identificador | Nome | Obs. |
|---|---|---|---|
| Organização | `iqeuvggxyitvuejrvwzf` | **External Project** | `plan: "free"` (confirmado via `GET /v1/organizations/{slug}`) |
| Projeto | ref `jshkwsajvxawvreuernv` | **3105** | região `ca-central-1`, status **`ACTIVE_HEALTHY`**, Postgres **17.11.0.003**, criado em 17/10/2026 |

**É o projeto usado pelo Zrok External?** Sim, por exclusão: é o **único** projeto da única organização
acessível. Atenção à divergência histórica: os relatórios anteriores citam o ref
`kycnhphfjpdiynxkwlub` (`RELATORIO_SUPABASE_MISSAO_17.md`, `RELATORIO_INTEGRACAO_SUPABASE_17_3.md`) —
**ref inexistente/errado**. O ref real é `jshkwsajvxawvreuernv`.

### 2.3 Diagnóstico do Storage (somente leitura)

| Pergunta | Resultado | Evidência |
|---|---|---|
| Storage disponível? | **SIM** | `GET https://jshkwsajvxawvreuernv.supabase.co/storage/v1/bucket` → **HTTP 200** |
| Buckets existentes? | **NENHUM** | resposta `[]` (lista vazia) com a chave `anon` |
| Bucket relacionado ao Zrok? | **NÃO existe** | idem |
| Público vs. privado | **N/A** — sem buckets; o padrão do Supabase ao criar é **privado** | — |
| Políticas de acesso | **não foi possível enumerar** | o token OAuth obtido **não tem o escopo `storage_read`**: `GET /v1/projects/{ref}/storage/buckets` → **HTTP 403** *"OAuth token missing required scopes (storage_read)"* |
| Espaço utilizado | **0 bytes** (derivado de 0 buckets) | endpoints de uso (`/usage`, `/billing/*`) → 404 neste escopo |
| Limites do plano Free | ver §6 | fonte: `supabase.com/pricing` (lido em 20/12/2026) |
| Plano | **free** confirmado | `GET /v1/organizations/iqeuvggxyitvuejrvwzf` → `"plan":"free"` |

**Permissões disponíveis (Management API via OAuth):**

- ✅ `GET /v1/projects`, `GET /v1/projects/{ref}`, `GET /v1/organizations/{slug}`
- ✅ `GET /v1/projects/{ref}/api-keys` (retorna `anon`, `service_role`, `default` publishable/secret)
- ❌ `GET /v1/projects/{ref}/storage/buckets` → 403 (falta `storage_read`)
- ❌ endpoints de billing/usage → 404

**Consequência:** a listagem de buckets foi obtida pela **API pública do Storage** (chave `anon`, que é
publicável por definição). Políticas RLS e uso detalhado exigirão ou o escopo `storage_read`, ou o
**Supabase MCP** (ferramentas com escopo de projeto), ou acesso direto ao Postgres — todos para uma
missão futura.

> Nenhuma chave foi exibida na conversa; `anon`/`service_role`/token OAuth ficaram em arquivos com
> permissão `600` em `/tmp/opencode/` apenas durante os probes de leitura.

---

## 3. Recursos já existentes no projeto (Etapa 4 — auditoria do backend)

### 3.1 Abstração de armazenamento — **já existe e é extensível**

- Contrato `StorageDriver` em `backend/src/services/storage/driver.ts:30-52`:
  `name`, `save(buffer)`, `read(key)`, `exists(key)`, `remove(key)`, `path(key)`, `basePath()` opcional;
  retorno `StoredFile{storageKey, sha256}` (`driver.ts:25`).
- `LocalStorageDriver` (`driver.ts:78`): base em `path.resolve(config.storagePath)`, chave `crypto.randomUUID()`
  (`:110`), gravação atômica `.tmp` + `rename` (`:114-116`), SHA-256 em memória (`:118`),
  anti-traversal com `validateStorageKey` ancorado no `baseDir` (`:59-70`, `:85-94`).
- Fábrica `resolveStorageDriver(kind)` (`driver.ts:157`) lê `config.storageDriver`; fábrica memoizada
  `getStorageDriver()` (`:172`); fachada `StorageService` em `data.service.ts:162-198`.
- **Ponto de encaixe pronto:** `s3`/valor desconhecido **lançam erro explícito, sem fallback silencioso**
  (`driver.ts:160-165`) — basta um `case 'supabase'` para habilitar o novo driver.

### 3.2 Variáveis de ambiente (nomes; valores não exibidos)

| Variável | Onde | Padrão |
|---|---|---|
| `STORAGE_PATH` | `config/index.ts:11,29` | `./uploads` |
| `STORAGE_DRIVER` | `config/index.ts:14,30` | `local` |
| `MAX_UPLOAD_SIZE` | `config/index.ts:15-17,31` | **10 MiB** (`10 * 1024 * 1024`) |
| `DATABASE_URL`, `JWT_SECRET`, `ZROK_HMAC_SECRET`, `TELEGRAM_*`, `API_PORT` | `config/index.ts:5-10` | — |

`backend/.env.example` declara **apenas** `STORAGE_PATH` (falta documentar `STORAGE_DRIVER` e `MAX_UPLOAD_SIZE`).
Docs: `docs/STORAGE_PERSISTENTE_RENDER.md:61-62` e `docs/GUIA_HOMOLOGACAO_RENDER.md:69-70`.

### 3.3 Fluxos

**Upload/publicação** (`routes/api.routes.ts:39-40` → `admin.controller.ts:287,359`):
multer *memory* (`:25`) → zod + feature existente (`:293-297`) → magic bytes `3105PATCH\0` (`:302-305`, `:385-388`)
→ `StorageService.saveFile` (`:307`, `:390`) → persiste `resourceVersion` com `storageKey` + `sha256` (`:317-327`, `:394-399`)
→ rollback apaga o arquivo se o DB falhar (`:332`).
Publicação: `POST /admin/patch/:featureId/publish` (`api.routes.ts:37`) → relê o arquivo e **recompara SHA-256**
antes de publicar (`admin.controller.ts:198-229`) → `ConfigService.publishPatchElement` (`:232`).
Catálogo dinâmico reconstruído com verificação por arquivo (`data.service.ts:487`, `544-563`).

**Download pelo iOS:** `POST /api/v1/client/resource/:id/download` (`api.routes.ts:19` → `api.controller.ts:158-194`).
Gates: RED (`:145`), não publicado (`:152-155`), versão ausente (`:162`), **SHA-256 recalculado** (`:172-183`),
`res.download` (`:194`). iOS: URL em `ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift:104`,
hash esperado vem do catálogo (`ZrokPublishedTabsView.swift:175`) e é conferido em
`ZrokPatchDownloadManager.swift:239-246` (cache `:205`).

**Erros:** `STORAGE_ERROR` 500 (`api.controller.ts:177`), `INTEGRITY_ERROR` (`:182`),
`PATCH_NOT_PUBLISHED` (`:154`), `PATCH_VERSION_NOT_FOUND` (`:163`), `INTERNAL_ERROR` (`:207`);
publicação 500 (`admin.controller.ts:208-228`); falha fatal de driver no boot com `process.exit(1)`
(`app.ts:58-64`); chave inválida/traversal (`driver.ts:61-69`, `:91`); `File not found` (`:125`).

**Testes existentes:** `resource.test.ts:49-179` (roundtrip/traversal), `missao21_dynamic_catalog.test.ts:364-400`
(driver local, fábrica, `s3` lança), `missao22_publication_flow.test.ts:53-360` (12 passos upload→publish→download→unpublish),
`missao14_contract.test.ts:535-616` (`STORAGE_ERROR`/`INTEGRITY_ERROR` e bloqueios P1-P3),
`setup.ts:9,26-38` (fixa `STORAGE_PATH` de teste).

**Documentação Render:** `docs/STORAGE_PERSISTENTE_RENDER.md:1-5` (doc apenas, nada aplicado),
`:27-33` (fs efêmero), `:37-52` (**Persistent Disk escolhido** vs S3), `:54-65` (procedimento:
disk + `STORAGE_DRIVER=local` + `STORAGE_PATH=/data/uploads`), `:80-96` (migração),
`:98-109` (caminho S3 **não implementado**); pendência em `docs/PLANO_FINAL_HOMOLOGACAO.md:37-52`.

**Menções a Supabase Storage:** **nenhuma** no código (grep `createClient(`, `SUPABASE_STORAGE` → 0).
Supabase só aparece como banco/pooler e em relatórios.

---

## 4. O que precisaria ser desenvolvido

1. **`SupabaseStorageDriver`** implementando `StorageDriver` (`save/read/exists/remove/path`),
   usando `@supabase/supabase-js` com **service role key** somente no backend.
2. **`case 'supabase'`** em `resolveStorageDriver()` (`driver.ts:157-165`) — mantendo o `local` como padrão
   e mantendo o erro explícito para valores inválidos.
3. **Validação de config no boot** (`config/index.ts` + `app.ts:58-64`): exigir `SUPABASE_URL` e
   `SUPABASE_SERVICE_ROLE_KEY` **somente** quando `STORAGE_DRIVER=supabase`.
4. **Tratamento de indisponibilidade**: timeouts, retry com backoff limitado, e erro HTTP tipado
   (`STORAGE_ERROR`) sem derrubar o processo; opcionalmente *fallback* para `local` em leitura.
5. **Bucket privado** `zrok-patches` (criação = missão futura, com autorização), com:
   - service role (bypass RLS) para o backend;
   - **nenhuma** política de leitura para `anon` (o iOS nunca fala com o Supabase);
   - chave de objeto determinística (ex.: `{resourceId}/{versionId}.3105`) para imutabilidade/cache.
6. **Testes**: unitário do driver com SDK *mockado*, contrato inalterado (catálogo/SHA-256),
   caso de falha do Supabase, caso de arquivo > limite.
7. **Docs**: atualizar `STORAGE_PERSISTENTE_RENDER.md`, `GUIA_HOMOLOGACAO_RENDER.md`, `.env.example`.

**Não precisa ser desenvolvido:** validação SHA-256 (já em 3 pontos), catálogo dinâmico, contrato iOS,
magic bytes, gates de publicação — todos permanecem como estão.

---

## 5. Arquivos que precisariam ser alterados (missão futura)

| Arquivo | Mudança |
|---|---|
| `backend/src/services/storage/driver.ts` | novo `SupabaseStorageDriver` + `case 'supabase'` na fábrica |
| `backend/src/config/index.ts` | variáveis `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` (opcionais, validadas sob demanda) |
| `backend/package.json` | dependência `@supabase/supabase-js` |
| `backend/.env.example` | documentar `STORAGE_DRIVER`, `MAX_UPLOAD_SIZE` e as `SUPABASE_*` |
| `backend/src/app.ts` | apenas se a validação de boot precisar de ajuste (`:58-64`) |
| `backend/src/tests/` | novo `supabase_storage_driver.test.ts` (SDK mockado) + caso de indisponibilidade |
| `docs/STORAGE_PERSISTENTE_RENDER.md`, `docs/GUIA_HOMOLOGACAO_RENDER.md`, `docs/PLANO_FINAL_HOMOLOGACAO.md` | procedimento Supabase vs Persistent Disk |

**Nenhum** arquivo iOS precisa mudar — o app continua baixando do backend com verificação de hash.
**Nenhuma** migration/tabela precisa mudar: `storageKey` já é um campo opaco em `resourceVersion`.

---

## 6. Limitações do plano Free (fonte: `supabase.com/pricing`, 20/12/2026)

| Item | Free | Impacto no Zrok |
|---|---|---|
| **Storage de arquivos** | **1 GB** | patches ≈ 297 KiB → **0,03 %** usado hoje |
| **Egress (cached)** | **5 GB/mês** | ≈ **119 mil downloads/mês** de um patch de 44 KB |
| **Tamanho máximo por arquivo** | **50 MB** | patches ≈ 43,5 KB e `MAX_UPLOAD_SIZE` = 10 MiB → **compatível** |
| Projetos ativos | 2 | já usa 1 |
| **Pausa por inatividade** | **após 1 semana sem atividade** | **risco principal** — projeto pausado = downloads fora do ar |
| Banco de dados | 500 MB | uso atual de catalog metadata é desprezível |
| Suporte | comunidade | — |
| Imagens/CDN | basic CDN, sem image transforms | irrelevante (binários `.3105`) |

**Verificação dos limites com o cenário real:**

- Consumo total atual: **304.415 bytes (≈ 297 KiB)** em 7 arquivos `.3105`
  (64.600 / 47.800 / 47.784 / 47.774 / 47.774 / 47.771 B + fixture de 915 B).
- Projeção: **100 patches ≈ 4,4 MB (0,4 % do 1 GB)**; **1.000 patches ≈ 44 MB (4,4 %)**.
- Arquivo maior hoje (64,6 KB) usa **0,13 %** do teto de 50 MB por arquivo.
- Conclusão numérica: **o plano Free suporta folgado o cenário atual e uma margem grande de crescimento.**

---

## 7. Riscos técnicos

| # | Risco | Severidade | Mitigação |
|---|---|---|---|
| R1 | **Projeto Free pausa após 1 semana de inatividade** → patches inacessíveis em produção | **alta** | *keep-alive* (ping diário barato), upgrade Pro (US$ 25/mês) ou manter o Persistent Disk do Render como primário |
| R2 | Indisponibilidade/timeout do Supabase no meio do download | alta | timeout + retry limitado, erro `STORAGE_ERROR` tipado, opcionalmente fallback de leitura para `local` |
| R3 | Vazamento da **service role key** (bypass RLS) | **crítica** | existe **somente** no ambiente do Render; nunca em commit, log, iOS ou web |
| R4 | Bucket público por engano | alta | criar **privado**; teste automatizado exigindo `public=false` e 401/403 para `anon` |
| R5 | Dupla contagem de egress (iOS → backend → Supabase) | média | contar no orçamento de 5 GB; usar o backend como único ponto de saída |
| R6 | Escopo OAuth sem `storage_read` → diagnóstico automatizado limitado | baixa | usar Supabase MCP (escopo de projeto) ou service key só no backend |
| R7 | Divergência de ref (`kycnhphfjpdiynxkwlub` vs `jshkwsajvxawvreuernv`) nos docs | média | corrigir documentação numa missão futura |
| R8 | Assinatura/token do backend para o Supabase (JWT de service role com exp) | média | usar `SUPABASE_SERVICE_ROLE_KEY` estática do dashboard; renovação manual |
| R9 | Corrupção/objeto órfão se o DB falhar após o upload | baixa | o padrão de **rollback já existe** (`admin.controller.ts:332`) — replicar para o driver remoto |
| R10 | Regressão do fluxo atual se o driver for trocado por engano | média | `STORAGE_DRIVER=local` continua sendo o padrão; novo driver atrás de flag |

---

## 8. Plano de testes (missão futura)

1. **Unitário** — `SupabaseStorageDriver` com SDK mockado: `save` retorna `storageKey`+`sha256`,
   `read`/`exists`/`remove`, chave inválida e traversal rejeitados (espelhando `resource.test.ts:49-179`).
2. **Fábrica** — `resolveStorageDriver('supabase')` retorna o driver; `local` continua padrão;
   valor inválido continua lançando (`missao21_dynamic_catalog.test.ts:364-400`).
3. **Contrato inalterado** — `missao22_publication_flow.test.ts:53-360` deve passar **sem modificação**
   (upload → publish → download → unpublish) com o driver local; e uma variante com o driver Supabase mockado.
4. **Integridade** — SHA-256 conferido em upload, publicação e download; corromper o objeto deve
   disparar `INTEGRITY_ERROR` (`api.controller.ts:182`).
5. **Indisponibilidade** — simular 5xx/timeout do Supabase: backend responde `STORAGE_ERROR` 500,
   **não** cai (`app.ts:58-64` só para falha de config).
6. **Limites** — arquivo > `MAX_UPLOAD_SIZE` (10 MiB) rejeitado; teste manual de arquivo > 50 MB
   contra o Supabase (esperado: 413/erro do servidor).
7. **Segurança** — bucket `public=false`; `anon` sem leitura; service key fora do bundle iOS
   (grep no `.ipa`/no código Swift).
8. **Estatísticas estáticas iOS** — reaproveitar `scripts/ios_static_checks_missao21.sh` e `missao22.sh`.
9. **Homologação Render** — seguir `docs/GUIA_HOMOLOGACAO_RENDER.md` e `docs/ROTEIRO_HOMOLOGACAO_IOS.md`.
10. **Smoke real** — 1 upload, 1 publicação, 1 download iOS verificado por hash, 1 unpublish.

---

## 9. Procedimento de implantação e reversão

### Implantação (fases, cada uma com autorização própria)

1. **Pré-condições:** bucket `zrok-patches` **privado** criado (manual/dashboard — missão futura);
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` registradas **apenas** no Render.
2. **Driver atrás de flag:** `STORAGE_DRIVER=supabase` em ambiente de homologação; `local` permanece padrão.
3. **Backfill:** subir os 7 patches existentes (304.415 B) para o bucket, **reconferindo SHA-256** contra
   `resourceVersion.sha256` — nada de confiar no upload.
4. **Validação:** suíte de testes + smoke E2E (etapas 9 e 10 do plano).
5. **Corte:** apontar produção, mantendo o conteúdo em **ambos** os lados por 1 ciclo.
6. **Monitorar:** uso do bucket, egress, taxa de erro do driver.

### Reversão

1. `STORAGE_DRIVER=local` + `STORAGE_PATH=/data/uploads` no Render → deploy de volta (o Persistent Disk
   e os arquivos locais **não são removidos**).
2. Nenhuma migration, nenhum dado apagado; o campo `storageKey` continua válido nos dois drivers
   (mesma chave gerada).
3. Bucket do Supabase é mantido (não destrutivo) até conferência manual de que nada depende dele.
4. Rollback é **config-only** — não exige mudança de código nem de banco.

---

## 10. Veredito

# ✅ APROVADO COM RESSALVAS

**Por que aprovado:** a arquitetura pedida (bucket privado, backend único operador, sem chave no iOS,
download controlado, SHA-256 preservado, catálogo intacto) é **totalmente compatível** com o código
existente — o ponto de extensão (`resolveStorageDriver`) já existe, os contratos já são opacos
(`storageKey`), e os limites numéricos do Free (1 GB, 50 MB/arquivo) cobrem o consumo real
(297 KiB, arquivo máximo 64,6 KB) com folga de **~3.400×** em armazenamento.

**Ressalvas (todas condicionantes):**

1. **R1 — pausa após 1 semana de inatividade** é o risco nº 1 para produção: exige keep-alive,
   upgrade para Pro ou manutenção do Persistent Disk do Render como primário.
2. Bucket, variáveis `SUPABASE_*` e criação do driver **não foram feitos** — dependem de missão
   posterior com autorização explícita.
3. Diagnóstico de **políticas RLS e uso detalhado ficou incompleto** (escopo OAuth sem `storage_read`);
   requer Supabase MCP ou leitura direta do Postgres.
4. Egress de 5 GB/mês é aparentemente suficiente (~119 mil downloads), mas precisa de observação
   porque o tráfego passa **duas** vezes pela rede.
5. Documentação ainda aponta `kycnhphfjpdiynxkwlub` (ref inválido) e Persistent Disk como escolha
   definitiva — deve ser corrigida antes do corte.

**Critério de conclusão:** ✅ diagnóstico comprovado · ✅ relatório criado ·
✅ estado original preservada (branch, HEAD, 58 alterações e backups intactos) ·
✅ nenhuma alteração de produção.
