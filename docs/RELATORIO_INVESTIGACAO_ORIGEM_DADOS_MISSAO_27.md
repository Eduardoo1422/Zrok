# Relatório — Missão 27 (INVESTIGAÇÃO DA ORIGEM DOS DADOS)

**Data:** 20/12/2026
**Classificação:** ✅ **CONCLUÍDA (somente leitura — nenhuma alteração foi feita)**
**Branch:** `build/missao-19-ipa` (inalterada)

Missão 27 — investigar a origem dos 105 recursos e 105 versões (conforme o
briefing) no PostgreSQL, classificar cada registro e produzir este relatório.

---

## 1. Metodologia e Escopo

- Fontes: dump individual dos registros do PostgreSQL (`/tmp/opencode/dump27.json`),
  contagem direta nas tabelas via Prisma (leitura), arquivos de script/teste do
  backend, migrations e documentação de missões correlatas.
- Todas as consultas foram somente leitura (SELECT/count/findMany). Nenhum
  `DELETE`, `UPDATE`, `INSERT` ou migração foi executado.
- Backup da investigação: `/home/guest/backups_missao_27/backup_missao_27_estado_atual_20261220.tar.gz`
  (SHA-256 `82ad4e1ffc4d8fb20624147dd400ce738245ee514aa81bda4dd4d5051552b636`).
- Não foram expostas credenciais/segredos (incluindo `SUPABASE_SERVICE_ROLE_KEY`).

## 2. Contagens verificadas (estado atual do banco)

| Tabela | Contagem | Observação |
|---|---:|---|
| `Category` | 106 | 104 "Integration Test Category" + 1 "Live Audit Category" + 1 "HTTP Audit Category" |
| `Feature` | 107 | 104 "Test Aimbot Pro" + 1 "Live Aimbot Pro" + 1 "HTTP Audit Aimbot" + 1 "Validação 17.9" (arquivada) |
| `Resource` | 106 | 104 × `test-patch.3105` + 1 × `live-test.3105` + 1 × `validacao.3105` |
| `ResourceVersion` | 106 | todas `1.0.0`; cada recurso tem exatamente 1 versão |

> Nota de contagem: a reconexão da Missão 26 registrou **105 recursos / 105
> versões** (dump `/tmp/opencode/recon_dump.json`: 105 recursos). A varredura
> atual registra **106 / 106**. A diferença é exatamente 1 recurso/versão
> (`test-patch.3105`, feature "Test Aimbot Pro"), criado em
> `2026-12-20T18:23:51Z` — ou seja, uma execução adicional do teste
> `live_integration_flow` que não constava da recon da Missão 26.

## 3. Categorias (106)

| Nome | Quantidade | Origem do sufixo no slug |
|---|---:|---|
| `Integration Test Category` | 104 | slug `integration-test-<timestamp ms>` — criado por `backend/src/tests/live_integration_flow.test.ts` (`slug: 'integration-test-' + Date.now()`) |
| `Live Audit Category` | 1 | slug `live-audit-1794100212708` — criado por `backend/src/scripts/run_live_integration.ts` (`slug: 'live-audit-' + Date.now()`) |
| `HTTP Audit Category` | 1 | slug `http-audit-<timestamp ms>` (ex.: `http-audit-1794100886046`) — criado por `backend/src/scripts/run_http_integration_audit.ts` (payload do slug via HTTP) |

- createdAt das categorias: de `2026-11-08T01:10:12Z` a `2026-12-20T18:23:51Z`.
- Todas com `enabled: true`.

## 4. Features (107)

| Nome | Quantidade | Status / flags | Recursos |
|---|---:|---|---|
| `Test Aimbot Pro` | 104 | GREEN, enabled, sem deletedAt | 1 cada (104) — `test-patch.3105` |
| `Live Aimbot Pro` | 1 | RED, enabled, sem deletedAt | 1 — `live-test.3105` |
| `HTTP Audit Aimbot` | 1 | GREEN, enabled, sem deletedAt | 0 |
| `Validação 17.9` | 1 | GREEN, enabled=false, deletedAt=`2026-12-17T16:01:55.702Z` (arquivada) | 1 — `validacao.3105` (órfão) |

- As 104 categorias "Integration Test Category" têm exatamente 1 feature
  ("Test Aimbot Pro") e 1 recurso ("test-patch.3105") cada — mapeamento 1:1.

## 5. Recursos (106)

| Filename | Quantidade | Tamanho | SHA-256 (prefixo) | targetBundleId | targetRelativePath / targetFilename |
|---|---:|---:|---|---|---|
| `test-patch.3105` | 104 | 23 | `6dffbcac2da2…` | `com.apple.mobile.MobileHouseArrest` | `Documents/test.plist` / `test.plist` |
| `live-test.3105` | 1 | 53 | `5478fe467a16…` | `com.apple.mobile.MobileHouseArrest` | `Documents/live.plist` / `live.plist` |
| `validacao.3105` | 1 | 82 | `83fad4477e61…` | `com.validation.missao179` | `Documents/Validation` / `validacao.3105` |

- Todos com mimeType `application/octet-stream`; as 104 de `test-patch.3105`
  compartilham o mesmo SHA-256 e tamanho (mesma content: magic `3105PATCH\0` + `{"test":true}`).

## 6. Versões (106)

- Todas a versão `1.0.0`, `releaseNotes: null`; cada recurso tem exatamente 1 versão.
- `test-patch.3105` (×104): sha `6dffbcac…`, 23 bytes.
- `live-test.3105` (×1): sha `5478fe46…`, 53 bytes.
- `validacao.3105` (×1): sha `83fad447…`, 82 bytes.
- Os 106 storageKeys das versões são distintos.

## 7. Origem dos registros

| Grupo | Origem | Evidência |
|---|---|---|
| 104 × ("Integration Test Category" + "Test Aimbot Pro" + `test-patch.3105`) | `backend/src/tests/live_integration_flow.test.ts` (describe "ZROK Live Integration Flow") | cria category `Integration Test Category` (slug com `Date.now()`), feature "Test Aimbot Pro" (status GREEN), resource `test-patch.3105`, target `com.apple.mobile.MobileHouseArrest` / `Documents/test.plist` / `test.plist`; o afterAll tenta limpar, mas os registros persistem |
| 1 × ("Live Audit Category" + "Live Aimbot Pro" + `live-test.3105`) | `backend/src/scripts/run_live_integration.ts` | cria category `Live Audit Category`, feature "Live Aimbot Pro" (description "Tested via live integration script"); o script itera status GREEN→YELLOW→RED e termina com RED; falha em etapa posterior (o `catch` chama `process.exit(1)` antes do `finally` de limpeza) |
| 1 × ("Live Audit Category" + "Validação 17.9" + `validacao.3105`) | Missão 17.9 (`RELATORIO_MISSAO_17_9.md`, `VALIDACAO_INTERFACE_17_9.md`) | feature "Validação 17.9", target bundle `com.validation.missao179`; a feature foi arquivada (`enabled=false`, `deletedAt`) |
| 1 × ("HTTP Audit Category" + "HTTP Audit Aimbot") | `backend/src/scripts/run_http_integration_audit.ts` | cria category/feature via endpoints HTTP admin; o recurso (`http_test.3105`) **não** foi persistido |
| Arquivo órfão no storage | script HTTP audit | `backend/uploads/0eb50c9c-…` (27 bytes): `3105PATCH\0{"httpTest":true}` — payload do http audit, sem versão/recurso no banco |

Migrations (`0_init`, `feature_deleted_at`, `resource_version_unique`) não criam
esses registros (só schema).

## 8. Classificação

| Registro | Classificação | Justificativa |
|---|---|---|
| `live-test.3105` (feature "Live Aimbot Pro") | **Legítimo** | origem do script de integração ao vivo; arquivo presente e conferido |
| `validacao.3105` (feature "Validação 17.9") | **Legítimo (por origem, porém órfão)** | origem da Missão 17.9; feature arquivada; arquivo presente e conferido |
| 104 × `test-patch.3105` (features "Test Aimbot Pro") | **Teste** | executados repetidamente do teste `live_integration_flow`; conteúdo sintético (`{"test":true}`) |
| 1 × `test-patch.3105` adicional (criado 2026-12-20T18:23:51Z) | **Teste (extra)** | mesma origem; não constava da recon da Missão 26 (que registrou 105/105) |
| Cadeia "HTTP Audit Category" + "HTTP Audit Aimbot" | **Teste (incompleta)** | script de auditoria HTTP; recurso não persistido |
| Arquivo `0eb50c9c…` | **Órfão** | payload httpTest, sem registro no banco |

Nenhum recurso corresponde a um patch `.3105` real de app (arquivo de patch de
HS não encontrado).

## 9. Verificação de arquivos (versões × storage)

| Versão | storageKey existe em `backend/uploads`? | SHA/size confere? |
|---|---|---|
| `live-test.3105` | sim (`8a430607-…`, 53 B) | sim |
| `validacao.3105` | sim (`fdba486a-…`, 82 B) | sim |
| 104 × `test-patch.3105` | **não** | não (arquivo ausente) |
| — | bucket Supabase | **0 objetos** |

- Conferência: 2 versões com arquivo local e hash/tamanho conferidos (as mesmas 2
  apontadas pela reconciliação da Missão 26).
- 104 versões sem arquivo local e sem objeto no bucket → downloads indisponíveis.
- Arquivos no diretório `backend/uploads`: 3 (dois conferidos + 1 órfão
  `0eb50c9c-…`).

## 10. Impacto

- **Catálogo público (`GET /api/v1/bootstrap`, via `FeatureService.getAll`)**:
  o filtro é `enabled: true`, `category.enabled`, `deletedAt: null`. As 104
  features "Test Aimbot Pro" (enabled, não arquivadas) e as features
  "Live Aimbot Pro" e "HTTP Audit Aimbot" (enabled) são expostas; a feature
  "Validação 17.9" (arquivada) é excluída.
- **Catálogo publicado (draft/published, `verifyPublishedElement`)**: exige
  arquivo legível + SHA-256 correto. Os 104 elementos `test-patch.3105` são
  descartados ("stored file unreadable"); apenas `live-test.3105` e
  `validacao.3105` (se publicados) passariam.
- **Downloads** (`POST /client/resource/:id/download`,
  `GET /admin/resource/:id/download`): para os 104 recursos de `test-patch.3105`
  não há arquivo → download impossível (storageKey sem arquivo em local nem
  bucket).
- **Painel web admin** (`/admin/feature`, `/admin/resource`, `/admin/category`):
  lista os dados de teste (104 "Test Aimbot Pro", 104 categorias
  "Integration Test Category", recursos `test-patch.3105`).

## 11. Conclusão e Recomendações

Resposta à pergunta-chave: os 106 recursos/106 versões não são dados reais do
produto; são **registros de validação/teste** criados por três mecanismos:

1. `backend/src/tests/live_integration_flow.test.ts` executado repetidamente
   (~104 vezes) → 104 categorias "Integration Test Category", 104 features
   "Test Aimbot Pro" e 104 recursos/versões `test-patch.3105` (idênticos,
   sem arquivo);
2. `backend/src/scripts/run_live_integration.ts` → 1 categoria "Live Audit
   Category", 1 feature "Live Aimbot Pro" (status RED) e 1 recurso
   `live-test.3105` (arquivo presente);
3. `backend/src/scripts/run_http_integration_audit.ts` → 1 categoria
   "HTTP Audit Category", 1 feature "HTTP Audit Aimbot" (sem recurso);
4. Missão 17.9 → 1 feature "Validação 17.9" (arquivada) + 1 recurso
   `validacao.3105` (arquivo presente).

Classificação resumida: **2 legítimos** (live-test, validacao), **104+1 de
teste** (test-patch, todos sem arquivo), **1 cadeia HTTP Audit incompleta** e
**1 arquivo órfão**.

Recomendações (não executadas — exigem autorização):

- Limpar os registros de teste (104 categorias "Integration Test Category",
  104 features "Test Aimbot Pro", 104 recursos/versões `test-patch.3105`, a
  cadeia "HTTP Audit Category"/"HTTP Audit Aimbot", e decidir sobre
  `live-test.3105` e `validacao.3105`);
- Backfill dos 104 patches `test-patch.3105` (arquivos não encontrados em
  storage local nem no bucket Supabase);
- Corrigir o cleanup dos testes (`live_integration_flow` afterAll) para que
  não deixe categoria/feature/recursos órfãos;
- Remover o arquivo órfão `backend/uploads/0eb50c9c-…`.
