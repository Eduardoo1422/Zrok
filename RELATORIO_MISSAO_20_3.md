# RELATÓRIO — MISSÃO 20.3: Planejamento de reconciliação do PostgreSQL de produção

**Data:** 2026-12-18
**Projeto:** `/home/guest/Zrok-primeira-versão` · Backend: `backend/`
**Produção:** PostgreSQL remoto do Supabase (Render: `zrok-api.onrender.com`)
**Branch / HEAD:** `build/missao-19-ipa` @ `8b93c9c` (inalterado — nenhum commit/push)
**Natureza:** APENAS PLANEJAMENTO — nenhum SQL executado, nenhuma migration criada, nenhum dado alterado.

---

## 1. Causa unificadora da divergência (histórico Git)

O banco de produção foi provisionado por **`db push` manual** (método registrado como "provável" na `AUDITORIA_MISSAO_6.md` §6) num ponto **anterior a `debf5cb`** — provavelmente com o schema do commit **`354ce23`** (17/10/2026), que é exatamente o código que ainda roda no Render.

Ordem cronológica dos commits que tocaram `schema.prisma`:

| Commit | Data | O que adicionou ao schema |
|---|---|---|
| `80eaea4` | 2026-09-24 | estrutura inicial |
| `2e06067` | 2026-09-27 | admin panel/backend |
| **`354ce23`** | **2026-10-17** | **← estado do banco de produção (db push)** |
| `debf5cb` | 2026-11-08 | `Feature.status` |
| `afdbb71` | 2026-11-11 | `LicenseKey.maskedKey`, `LicenseKey.username`, `Device.lastIp`, tabela `UsernameToken` |
| `93c4e66` | 2026-12-17 | migrations criadas no Git (`0_init` + `feature_deleted_at` + `resource_version_unique`) |

**Consequência:** as 7 diferenças listadas são todas explicadas por esta única linha do tempo. Nenhuma é inesperada.

## 2. Comparação completa banco × schema

### 2.1 Tabelas (10 models no schema × 9 no banco)

| Model | No banco | Observação |
|---|---|---|
| User, LicenseKey, Device, Category, Feature, Resource, ResourceVersion, AuditLog, AppConfig | ✅ existem | 9 tabelas |
| **UsernameToken** | ❌ **inexistente** | entrou no schema em `afdbb71` |

### 2.2 Colunas divergentes (as 7 confirmadas)

| Tabela | Coluna | Schema (tipo / default) | 0_init | No banco | Origem |
|---|---|---|---|---|---|
| LicenseKey | `maskedKey` | `TEXT` (nullable) | linha 21 | ❌ | `afdbb71` |
| LicenseKey | `username` | `TEXT` (nullable) + UNIQUE | linhas 22, 164 | ❌ | `afdbb71` |
| Device | `lastIp` | `TEXT` (nullable) | linha 61 | ❌ | `afdbb71` |
| Feature | `status` | `TEXT NOT NULL DEFAULT 'GREEN'` | linha 91 | ❌ | `debf5cb` |
| Feature | `deletedAt` | `TIMESTAMP(3)` (nullable) | — (só na mig. `20261210190000`) | ❌ | `93c4e66` |
| UsernameToken | *(tabela inteira)* | 7 colunas | linhas 42–52 | ❌ | `afdbb71` |
| ResourceVersion | índice `(resourceId, version)` UNIQUE | `@@unique` linha 133 | — (só na mig. `20261210200000`) | ❌ | `93c4e66` |

### 2.3 Estruturas **compatíveis** (não listadas como divergentes)

- Enum `LicenseStatus` + coluna `LicenseKey.status` → existem (não constam nas diferenças)
- Demais colunas de LicenseKey (`keyIdentifier`, `keyHash`, `durationDays`, `expiresAt`, `activatedAt`, pausa, `maxDevices`, `notes`, `createdBy`, timestamps) → compatíveis
- Colunas de Device (`deviceIdentifier`, `licenseKeyId`, `platform`, `appVersion`, `firstSeenAt`, `lastSeenAt`, `active`, timestamps) → compatíveis
- PKs das9 tabelas existentes → compatíveis
- Índices únicos existentes (`User_username_key`, `LicenseKey_keyIdentifier_key`, `LicenseKey_keyHash_key`, `Device_deviceIdentifier_licenseKeyId_key`, `Category_slug_key`) → compatíveis
- FKs existentes (`Device_licenseKeyId_fkey`, `Feature_categoryId_fkey`, `Resource_featureId_fkey`, `ResourceVersion_resourceId_fkey`) → compatíveis

### 2.4 ON DELETE / ON UPDATE (item 3 da missão)

| FK | 0_init / schema | Situação |
|---|---|---|
| `UsernameToken_licenseKeyId_fkey` | `ON DELETE CASCADE ON UPDATE CASCADE` | **a criar** (tabela nova) — sem impacto em dados |
| `Device_licenseKeyId_fkey` | `ON DELETE RESTRICT ON UPDATE CASCADE` | **já existe** — não tocar |
| Demais FKs | RESTRICT/CASCADE | já existentes — não tocar |

### 2.5 Dados existentes e impacto

| Tabela | Registros | Impacto das alterações propostas |
|---|---|---|
| LicenseKey | **4** | `ADD COLUMN` não altera linhas; `username` ficará `NULL` nos4 |
| Device | **1** | `lastIp` ficará `NULL` |
| Feature | 0 | nenhuma linha |
| ResourceVersion | 0 | nenhum conflito de índice |
| demais | — | não tocou |

**Conflitos de unicidade (item 4):**
- `LicenseKey_username_key`: a coluna **não existe**, logo todos os4 valores serão `NULL` — o Postgres permite múltiplos `NULL` em índice único → **sem conflito**.
- `ResourceVersion(resourceId, version)`: tabela com **0 registros** → **sem conflito**.
- `UsernameToken.tokenHash`: tabela nova e vazia → **sem conflito**.

## 3. Riscos identificados

| # | Risco | Severidade | Mitigação |
|---|---|---|---|
| R1 | `CREATE UNIQUE INDEX LicenseKey_username_key` falhar se houvesse usernames duplicados | **baixa** (impossível — coluna ausente ⇒ todos NULL) | verificação prévia: `count(*) de grupos duplicados` antes de criar o índice |
| R2 | `Feature.status NOT NULL DEFAULT` em tabela com dados | **não se aplica** (0 registros) | confirmar contagem = 0 antes |
| R3 | Lock de tabela durante `ADD COLUMN` | **baixa** (LicenseKey=4 linhas, Device=1) | executar em janela de baixo tráfego |
| R4 | Ordem errada: deploy do código novo ANTES das colunas ⇒ `P2022` persiste | **alta se inverter** | **estrutura primeiro, deploy depois** (o código antigo do Render não consulta as colunas novas — adicionar é backward-compatible) |
| R5 | Reaplicar `0_init` inteira ⇒ falha `CREATE TABLE` (tabelas já existem) | **alta se fizer** | **nunca** reaplicar `0_init`; usar baseline (§5) |
| R6 | Perda de dados | **nula** | todas as operações são aditivas (`ADD COLUMN`, `CREATE TABLE` vazia, `CREATE INDEX`); zero `DROP/DELETE/UPDATE` |
| R7 | Divergência futura se alguém provisionar novo ambiente com `db push` | média | documentar; futuro: `migrate deploy` no build (AUDITORIA_MISSAO_6.md §6.6) |

## 4. Estratégia recomendada

**Baseline controlado + alterações estruturais aditivas e idempotentes** (§4.1), seguido do **registro das 3 migrations como aplicadas** (§5) — **sem** reaplicar a `0_init`, **sem** `migrate deploy`, **sem** `db push`, **sem** `migrate reset`.

Ordem das etapas (cada uma só após validação da anterior):

1. Backup verificável (§6)
2. Verificações prévias (contagens, duplicatas)
3. SQLs aditivos por etapa (§4.1)
4. Validação estrutural (`migrate diff` vazio)
5. Baseline de `_prisma_migrations` (§5)
6. Validação final + teste do app

> **Alternativa avaliada (item 6 da missão):** uma *migration de reconciliação própria* no Git seria possível **apenas** se escrita com `IF NOT EXISTS` (o local já está *up to date*; uma migration sem essa proteção quebraria o ambiente local). Não foi escolhida porque: (a) a `AUDITORIA_MISSAO_6.md` §6 já documenta o baseline como estratégia oficial; (b) não contamina o histórico compartilhado; (c) as migrations existentes já cobrem a criação do zero em qualquer ambiente novo. **Decisão final: baseline controlado.**

### 4.1 SQL proposto — somente o que falta, separado por etapa

> Todos os comandos são **aditivos** e idempotentes (`IF NOT EXISTS`). Nenhum altera ou remove dados. **NÃO EXECUTAR sem autorização.**

**Etapa A — LicenseKey (2 colunas + 1 índice):**
```sql
ALTER TABLE "LicenseKey" ADD COLUMN IF NOT EXISTS "maskedKey" TEXT;
ALTER TABLE "LicenseKey" ADD COLUMN IF NOT EXISTS "username" TEXT;
-- pré-requisito verificado: coluna nova => todos NULL => índice único não conflita
CREATE UNIQUE INDEX IF NOT EXISTS "LicenseKey_username_key" ON "LicenseKey"("username");
```

**Etapa B — Device (1 coluna):**
```sql
ALTER TABLE "Device" ADD COLUMN IF NOT EXISTS "lastIp" TEXT;
```

**Etapa C — Feature (2 colunas; tabela com 0 registros):**
```sql
ALTER TABLE "Feature" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'GREEN';
ALTER TABLE "Feature" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
```

**Etapa D — UsernameToken (tabela nova, vazia) + índice:**
```sql
CREATE TABLE IF NOT EXISTS "UsernameToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "licenseKeyId" TEXT NOT NULL,
    "deviceIdentifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "used" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UsernameToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "UsernameToken_tokenHash_key" ON "UsernameToken"("tokenHash");
-- FK (ADD CONSTRAINT não tem IF NOT EXISTS => executar só se ausente, verificando antes):
-- ALTER TABLE "UsernameToken" ADD CONSTRAINT "UsernameToken_licenseKeyId_fkey"
--   FOREIGN KEY ("licenseKeyId") REFERENCES "LicenseKey"("id")
--   ON DELETE CASCADE ON UPDATE CASCADE;
```

**Etapa E — Índice ResourceVersion (tabela com 0 registros):**
```sql
CREATE UNIQUE INDEX IF NOT EXISTS "ResourceVersion_resourceId_version_key"
  ON "ResourceVersion"("resourceId", "version");
```

**Não incluído de propósito:** `CREATE TYPE LicenseStatus`, `CREATE TABLE` das9 tabelas já existentes, índices/FKs já existentes — tudo isso **já está** no banco e falharia se recriado.

## 5. Estratégia de baseline de `_prisma_migrations` (item 5)

**Situação:** `_prisma_migrations` **não existe** ⇒ o Prisma considera as3 migrations "não aplicadas" (falso negativo — o conteúdo delas, no que interessa, precisa ser reconciliado manualmente conforme §4).

**Procedimento — registrar SEM executar:**

1. Criar a tabela `_prisma_migrations` com o schema oficial do Prisma (se não existir):
```sql
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" VARCHAR(36) NOT NULL PRIMARY KEY,
    "checksum" VARCHAR(64) NOT NULL,
    "finished_at" TIMESTAMPTZ,
    "migration_name" VARCHAR(255) NOT NULL,
    "logs" TEXT,
    "rolled_back_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count" INTEGER NOT NULL DEFAULT 0
);
```
2. Registrar cada uma das3 como aplicada (ferramenta oficial, calcula o checksum correto):
```bash
npx prisma migrate resolve --applied "0_init"
npx prisma migrate resolve --applied "20261210190000_feature_deleted_at"
npx prisma migrate resolve --applied "20261210200000_resource_version_unique"
```
> `migrate resolve` **escreve apenas** em `_prisma_migrations` (linha de metadado) — não toca em tabelas de dados. É exatamente a recomendação da `AUDITORIA_MISSAO_6.md` §6.3.

3. **Nunca** reaplicar o SQL da `0_init` (falharia por `CREATE TABLE` duplicado — R5).

**Ordem:** §4 primeiro (estrutura real), §5 depois (registro). Assim, quando o Prisma comparar `checksum` + estado, o banco estará de fato sincronizado.

## 6. Plano de backup verificável (item 7)

`psql`/`pg_dump` **não estão instalados** e instalar pacotes exige autorização. Plano em camadas:

**Camada 1 — Backup lógico por leitura (sem dependências novas):**
- Script Node + Prisma Client (`$queryRawUnsafe` com `SELECT *` de todas as tabelas) → grava JSON estruturado em `/tmp/opencode/backup_pre_reconciliacao.json` (redigindo credenciais).
- Volume: tabelas pequenas (LicenseKey=4, Device=1, demais≈0) → viável e completo.

**Camada 2 — Snapshot do provedor:**
- Painel do Supabase → **Backups/Point-in-time Recovery**: criar snapshot manual antes da intervenção (ação do usuário, sem custo de script).

**Verificação (obrigatória):**
1. Reler o backup e conferir contagens por tabela (LicenseKey=4, Device=1, …) — batem com a auditoria 20.2
2. Calcular hash SHA-256 do JSON de backup e registrar no relatório de execução
3. Critério: backup só é considerado válido se a releitura reproduzir as mesmas contagens

**Recuperação:** em caso de qualquer problema, restaurar por `INSERT` a partir do JSON (o plano não prevê nenhuma operação que perca dados; o backup é salvaguarda).

## 7. Critérios de validação pós-correção (item 8)

| # | Critério | Como verificar | Esperado |
|---|---|---|---|
| V1 | Zero divergência estrutural | `npx prisma migrate diff --from-url <prod> --to-schema-datamodel prisma/schema.prisma --script` | `-- This is an empty migration.` |
| V2 | Histórico consistente | `npx prisma migrate status` | `3 migrations found` + `Database schema is up to date!` |
| V3 | Dados preservados | contagens (leitura) | `LicenseKey = 4`, `Device = 1` (idênticas à 20.2) |
| V4 | Colunas novas presentes | `information_schema.columns` | `maskedKey`, `username`, `lastIp`, `status`, `deletedAt` existem; `UsernameToken` existe |
| V5 | Registros existentes intactos | leitura pontual (sem expor conteúdo) | os4 LicenseKey e o Device continuam com os mesmos `id`/`keyIdentifier` |
| V6 | Índices criados | `pg_indexes` | `LicenseKey_username_key`, `UsernameToken_tokenHash_key`, `ResourceVersion_resourceId_version_key` |
| V7 | App sem `P2022` | deploy do código novo + logs | nenhum erro `maskedKey does not exist` |
| V8 | Fluxo de ativação | `POST /api/v1/license/validate` (teste não-destrutivo) | resposta tipada, sem erro de schema |

## 8. Resumo executivo

- **O que falta ao banco:** 5 colunas (`maskedKey`, `username`, `lastIp`, `status`, `deletedAt`), 1 tabela (`UsernameToken` + índice + FK), 1 índice único (`ResourceVersion`), e o histórico `_prisma_migrations` (baseline de3 migrations).
- **Causa:** `db push` manual com o schema de `354ce23`; nunca mais sincronizado; migrations só criadas no Git em `93c4e66`.
- **Segurança:** 100% aditivo — nenhum `DROP/DELETE/UPDATE`; impacto zero nos4 licenças e1 dispositivo existentes.
- **Recomendação:** backup em2 camadas → SQLs idempotentes por etapa (§4.1) → baseline com `migrate resolve` (§5) → validação V1–V8.
- **Nada foi executado.** Aguarda-se autorização explícita para qualquer escrita.

---

*Relatórios relacionados:* `RELATORIO_MISSAO_20_3.md` (este) · `DIAGNOSTICO_VALIDACAO_LICENSE_19_3.md` · `AUDITORIA_MISSAO_6.md` (§6 — estratégia de baseline).
