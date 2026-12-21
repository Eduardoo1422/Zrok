# RELATÓRIO — MISSÃO 20.4: Revisão final do plano de reconciliação

**Data:** 2026-12-18
**Projeto:** `/home/guest/Zrok-primeira-versão` · Backend: `backend/`
**Referência:** `RELATORIO_MISSAO_20_3.md` (plano auditado)
**Branch / HEAD:** `build/missao-19-ipa` @ `8b93c9c` (inalterado — nenhum commit/push)
**Natureza:** APENAS REVISÃO — nenhum SQL executado, nenhum backup executado, nenhum `resolve`/`deploy`, nenhum arquivo de migration alterado, nenhum dado tocado.

---

## 0. Veredito resumido

**APROVADO COM 4 AJUSTES OBRIGATÓRIOS** (§5). Nenhuma etapa foi reprovada; os ajustes fecham as únicas lacunas de idempotência/ordem encontradas.

| Etapa | Veredito | Observação |
|---|---|---|
| Backup (20.3 §6) | ✅ APROVADO | + `chmod 600`, redigir só conn-string, adicionar prova de restauração (§8) |
| Pré-checks (20.3 §4 passo 2) | ✅ APROVADO | mover a checagem de duplicatas para **entre** ADD COLUMN e CREATE INDEX |
| SQL Etapa A (LicenseKey) | ✅ APROVADO | com o movimento da checagem acima |
| SQL Etapa B (Device) | ✅ APROVADO | — |
| SQL Etapa C (Feature) | ✅ APROVADO | C2 duplica a migration `20261210190000` — intencional e segura (§4) |
| SQL Etapa D (UsernameToken) | ⚠️ APROVADO COM AJUSTE | FK `ADD CONSTRAINT` **não** tem `IF NOT EXISTS` → exige guarda por existência (§5-A3) |
| SQL Etapa E (ResourceVersion) | ✅ APROVADO | duplica a migration `20261210200000` — intencional e segura (§4) |
| Baseline `_prisma_migrations` | ⚠️ APROVADO COM CONDIÇÕES | só após `migrate diff` vazio; 3 `resolve` consecutivos; nunca `deploy` na janela parcial (§5-B) |
| Ordem global (20.3 §4) | ✅ APROVADO | backup → checks → SQL → validação → baseline → validação final |
| Rollback por etapa | ⚠️ APROVADO COM AJUSTE | SQL de reversão por etapa ausente no 20.3 → incluído em §9 |
| Compat. backend em produção | ✅ APROVADO | backward-compatible (§10) |

---

## 1. Método da revisão (evidências coletadas, somente leitura)

| Fonte | O que se verificou |
|---|---|
| `backend/prisma/schema.prisma` (157 linhas) | modelo-alvo de cada coluna/tabela/índice |
| `prisma/migrations/0_init/migration.sql` (189 linhas) | conteúdo integral: 10 tabelas, enum, 7 índices únicos, 5 FKs |
| `prisma/migrations/20261210190000_feature_deleted_at/migration.sql` | 1 statement: `ADD COLUMN "deletedAt" TIMESTAMP(3)` |
| `prisma/migrations/20261210200000_resource_version_unique/migration.sql` | 1 statement: `CREATE UNIQUE INDEX ...("resourceId","version")` |
| Binário `node_modules/@prisma/engines/schema-engine-debian-openssl-1.1.x` (strings) | DDL oficial da `_prisma_migrations` do Prisma 5.22 e comportamento do `markMigrationApplied` |
| `node_modules/prisma/build/index.js` (strings) | `migrate resolve` → RPC `markMigrationApplied` (grava registro, **não** executa SQL da migration) |
| Auditoria 20.2 (`missao_20_2_auditoria.txt`) | estado real do banco (9 tabelas, 4 LicenseKey, 1 Device, 0 Feature/ResourceVersion, sem `_prisma_migrations`) |

**Nenhum comando da lista proibida foi executado nesta missão.**

---

## 2. Item 1 — SQL das etapas A–E, linha por linha

### Etapa A — LicenseKey (2 colunas + 1 índice)
| # | Statement | Veredito | Justificativa |
|---|---|---|---|
| A1 | `ALTER TABLE "LicenseKey" ADD COLUMN IF NOT EXISTS "maskedKey" TEXT;` | ✅ | Idêntico a `0_init` linha 21 (`"maskedKey" TEXT`). Nullable ⇒ zero impacto nas 4 linhas. `IF NOT EXISTS` ⇒ idempotente. |
| A2 | `ALTER TABLE "LicenseKey" ADD COLUMN IF NOT EXISTS "username" TEXT;` | ✅ | Idêntico a `0_init` linha 22. Nullable ⇒ 4× `NULL`. |
| A3 | `CREATE UNIQUE INDEX IF NOT EXISTS "LicenseKey_username_key" ON "LicenseKey"("username");` | ✅ | Idêntico a `0_init`. Postgres permite múltiplos `NULL` em índice único ⇒ 4 `NULL` não conflitam. Exige A2 concluído. |

### Etapa B — Device
| # | Statement | Veredito | Justificativa |
|---|---|---|---|
| B1 | `ALTER TABLE "Device" ADD COLUMN IF NOT EXISTS "lastIp" TEXT;` | ✅ | Idêntico a `0_init` (`"lastIp" TEXT`). 1 linha ⇒ `NULL`. |

### Etapa C — Feature (tabela com **0 registros**)
| # | Statement | Veredito | Justificativa |
|---|---|---|---|
| C1 | `ALTER TABLE "Feature" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'GREEN';` | ✅ | Idêntico a `0_init`. `NOT NULL DEFAULT` em tabela vazia = operação de metadados (PG ≥ 11), instantânea. Se existisse linha, o default preencheria (aqui: 0). |
| C2 | `ALTER TABLE "Feature" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);` | ✅ | Nullable, tabela vazia. **Conteúdo idêntico à migration `20261210190000`** — ver §4. |

### Etapa D — UsernameToken (tabela nova, vazia)
| # | Statement | Veredito | Justificativa |
|---|---|---|---|
| D1 | `CREATE TABLE IF NOT EXISTS "UsernameToken" (...)` | ✅ | 7 colunas + PK conferidas **uma a uma** contra `0_init` linhas 42–52 e contra `model UsernameToken` do schema: `id TEXT`, `tokenHash TEXT NOT NULL`, `licenseKeyId TEXT NOT NULL`, `deviceIdentifier TEXT NOT NULL`, `expiresAt TIMESTAMP(3) NOT NULL`, `used BOOLEAN NOT NULL DEFAULT false`, `createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`, `PRIMARY KEY (id)`. **Bate exato.** |
| D2 | `CREATE UNIQUE INDEX IF NOT EXISTS "UsernameToken_tokenHash_key" ON "UsernameToken"("tokenHash");` | ✅ | Idêntico a `0_init`. Tabela vazia ⇒ sem conflito. |
| D3 | `ALTER TABLE "UsernameToken" ADD CONSTRAINT "UsernameToken_licenseKeyId_fkey" ... ON DELETE CASCADE ON UPDATE CASCADE;` | ⚠️ **AJUSTE** | `ADD CONSTRAINT` **não aceita `IF NOT EXISTS`** e não é idempotente (segunda execução = erro `42710`). O 20.3 já o deixou comentado com aviso; o ajuste **A3** (§5) formaliza a guarda por consulta a `pg_constraint` antes de executar. Referência `LicenseKey("id")` existe ⇒ FK válida. |

### Etapa E — ResourceVersion (tabela com **0 registros**)
| # | Statement | Veredito | Justificativa |
|---|---|---|---|
| E1 | `CREATE UNIQUE INDEX IF NOT EXISTS "ResourceVersion_resourceId_version_key" ON "ResourceVersion"("resourceId","version");` | ✅ | **Conteúdo idêntico à migration `20261210200000`** — ver §4. Tabela vazia ⇒ sem conflito de unicidade. |

**Conclusão do item 1:** 11 statements revisados → 10 aprovados como estão, 1 (D3) aprovado sob guarda obrigatória.

---

## 3. Item 2 — Idempotência de cada operação

| Operação | Idempotente? | Mecanismo |
|---|---|---|
| `ADD COLUMN IF NOT EXISTS` (A1, A2, B1, C1, C2) | ✅ Sim | segunda execução = no-op |
| `CREATE TABLE IF NOT EXISTS` (D1) | ✅ Sim | no-op |
| `CREATE UNIQUE INDEX IF NOT EXISTS` (A3, D2, E1) | ✅ Sim | no-op |
| `ADD CONSTRAINT` FK (D3) | ❌ **Não** | erro em re-execução → **guarda obrigatória A3 (§5)** |
| `CREATE TABLE IF NOT EXISTS _prisma_migrations` | ✅ Sim | no-op |
| `prisma migrate resolve --applied <nome>` | ⚠️ **Não comprovadamente** | a `_prisma_migrations` **não tem constraint única em `migration_name`** (DDL oficial, §7) → re-execução poderia duplicar a linha. **Guarda obrigatória B2 (§5):** verificar `migrate status` antes e confirmar exatamente 3 linhas depois. |
| `prisma migrate diff` / `migrate status` / consultas de catálogo | ✅ | somente leitura |

---

## 4. Item 5 + pedido especial — migrations que já contêm alterações do SQL A–E

**Mapa completo de duplicação (cada mudança × quem a entrega):**

| Conteúdo | Em `0_init`? | Em mig. `190000`? | Em mig. `200000`? | Entregue por | Gravado por |
|---|---|---|---|---|---|
| `LicenseKey.maskedKey` | ✅ linha 21 | — | — | **A1** | `resolve 0_init` |
| `LicenseKey.username` | ✅ linha 22 | — | — | **A2** | `resolve 0_init` |
| Índice `LicenseKey_username_key` | ✅ | — | — | **A3** | `resolve 0_init` |
| `Device.lastIp` | ✅ | — | — | **B1** | `resolve 0_init` |
| `Feature.status` | ✅ | — | — | **C1** | `resolve 0_init` |
| `Feature.deletedAt` | ❌ | ✅ **único conteúdo** | — | **C2** | `resolve 20261210190000` |
| Tabela `UsernameToken` + índice + FK | ✅ | — | — | **D1–D3** | `resolve 0_init` |
| Índice `ResourceVersion(resourceId,version)` | ❌ | — | ✅ **único conteúdo** | **E1** | `resolve 20261210200000` |

**Resposta direta à questão da missão:** **sim, há duplicação** — as migrations `20261210190000_feature_deleted_at` e `20261210200000_resource_version_unique` contêm, respectivamente, exatamente os statements **C2** e **E1**; e a `0_init` contém exatamente **A1–A3, B1, C1, D1–D3**. Ou seja: **as três migrations têm conteúdo já coberto pelo SQL A–E.**

**Por que isso é seguro (e não gera histórico inconsistente):**

1. O plano **nunca executa** as migrations — só as **registra** via `resolve --applied`. `markMigrationApplied` (verificado no binário do schema-engine) apenas insere uma linha de metadado com o checksum calculado **pelo próprio Prisma a partir do arquivo**. Não há dupla execução possível: cada mudança é entregue **uma única vez**, pelo SQL manual idempotente.
2. O plano é **obrigatoriamente** "SQL primeiro, baseline depois" (§6). Se fosse ao contrário, o banco ficaria com histórico afirmando "aplicado" sem a estrutura existir — inseguro.
3. O checksum registrado sempre casa com `migrate status` porque é gerado do mesmo arquivo em `93c4e66`, que **não será alterado** (alterar migration já registrada produziria o erro "`was modified after it was applied`").
4. As migrations continuam íntegras e válidas para **qualquer banco novo** (`migrate deploy` num ambiente fresh cria tudo do zero). O plano não modifica nenhum arquivo delas.

**Risco residual real (a única janela perigosa):** se o baseline ficar **parcial** (ex.: `0_init` gravado e as outras duas não) e alguém executar `migrate deploy` nesse intervalo, o Prisma tentaria aplicar `190000`/`200000` **por cima** de C2/E1 já executadas → erro `column already exists` / `relation already exists` → migration marcada como *failed* e deploy bloqueado até `resolve --rolled-back`. **Mitigação obrigatória (§5-B2):** executar os 3 `resolve` em sequência ininterrupta, validar `migrate status` imediatamente, e **proibir qualquer `migrate deploy` até o status mostrar 3/3 aplicadas.**

**Alternativa avaliada (registrada, não adotada):** *hibrida* — executar manualmente só A, B, C1, D; gravar `0_init`; e deixar `migrate deploy` aplicar `190000` e `200000` nativamente (eliminaria a duplicação C2/E1). Rejeitada como plano principal porque: (a) exige `migrate deploy`, excluído pelas regras; (b) o SQL das migrations não é idempotente (`ADD COLUMN`/`CREATE UNIQUE INDEX` sem `IF NOT EXISTS`), piorando a recuperabilidade; (c) a duplicação do plano principal é conceitual, não operacional. Pode ser adotada se o usuário preferir execução canônica das duas migrations menores — decisão dele.

---

## 5. Ajustes obrigatórios (condições da aprovação)

**A3 — Guarda da FK (Etapa D):** antes de D3, executar somente leitura:
```sql
SELECT conname FROM pg_constraint
WHERE conname = 'UsernameToken_licenseKeyId_fkey'
  AND conrelid = '"UsernameToken"'::regclass;
```
→ se retornar linha: **pular D3**; se vazia: executar D3. Idempotência ganha por guarda.

**B1 — Ordem do baseline:** os 3 `resolve` só após o `migrate diff` vazio (V1). **SQL primeiro, registro depois.**

**B2 — Guarda dos `resolve`:**
1. antes: `npx prisma migrate status` deve mostrar exatamente **3 não aplicadas** e `_prisma_migrations` ausente/sem as 3;
2. rodar os 3 `resolve --applied` **em sequência, sem interrupção**;
3. depois: `SELECT count(*), count(DISTINCT migration_name) FROM _prisma_migrations;` → deve ser **3 e 3** (protege contra duplicação de linha, já que não há unique em `migration_name`);
4. **proibir `migrate deploy`** até esse estado confirmado.

**C1 — Checagem de duplicatas reposicionada:** a verificação de `LicenseKey.username` duplicado deve rodar **depois de A2 e antes de A3** (coluna recém-criada ⇒ trivialmente sem duplicatas, mas formaliza o pré-requisito do índice); a de `UsernameToken.tokenHash` **depois de D1 e antes de D2**. A ordem da 20.3 (tudo no passo 2, antes das colunas existirem) é inócuo — a nova posição é correta.

---

## 6. Item 6 — Ordem correta das operações

Ordem do 20.3 auditada e **mantida** (justificativa entre parênteses):

1. **Backup verificável** (proteção antes de qualquer coisa)
2. Pré-checks de leitura (contagens, duplicatas, existência da FK)
3. **SQL A → B → C → D → E** (aditivo; cada etapa só após validar a anterior)
   - dentro de A: A1 → A2 → *checagem duplicatas* → A3
   - dentro de D: D1 → *checagem duplicatas* → D2 → *guarda FK* → D3
4. **Validação estrutural** `migrate diff --from-url <prod> --to-schema-datamodel schema.prisma --script` → vazio  *(prova de que A–E + estrutura existente = schema)*
5. **Baseline:** `CREATE TABLE IF NOT EXISTS _prisma_migrations` + 3× `resolve --applied` (§5-B)
6. **Validação final:** `migrate status` (3/3, up to date) + contagens (4/1) + teste do endpoint
7. Só então — **em missão futura e autorizada** — deploy do código novo

**Por que SQL antes do baseline (item 6 crítico):** se o baseline viesse primeiro e o SQL falhasse no meio, o banco afirmaria "up to date" enquanto `migrate diff` mostrasse divergência — estado enganoso e não auto-explicável. Na ordem proposta, uma falha no meio deixa o baseline pendente, que é **visível e retomável** (`migrate status` acusa, e reexecutar os `resolve` restantes resolve). Janela perigosa só existe durante o baseline (§4) → mitigada por B2.

---

## 7. Item 7 — Segurança do `prisma migrate resolve --applied`

| Aspecto | Achado (evidência) | Avaliação |
|---|---|---|
| O que executa | RPC `markMigrationApplied` → `schema-engine/core/src/commands/mark_migration_applied.rs` → **INSERT de metadado** (nome + checksum calculado do arquivo + timestamps) | ✅ **Não executa o SQL da migration** — nenhum `CREATE/ALTER` é disparado |
| Precisa da tabela? | O binário contém `Invariant violation: called markMigrationRolledBack on a database without migrations table`; o `resolve --applied` insere linha e, no Prisma 5.22, cria a tabela se ausente | ✅ **O plano cria `_prisma_migrations` antes** (com `IF NOT EXISTS`), cobrindo qualquer um dos dois comportamentos — removendo a incerteza |
| DDL da tabela oficial (extraída do binário) | `id VARCHAR(36) PK NOT NULL, checksum VARCHAR(64) NOT NULL, finished_at TIMESTAMPTZ, migration_name VARCHAR(255) NOT NULL, logs TEXT, rolled_back_at TIMESTAMPTZ, started_at TIMESTAMPTZ NOT NULL DEFAULT now(), applied_steps_count INTEGER NOT NULL DEFAULT 0` | ✅ O DDL do 20.3 §5 **bate** (tipos/tamanhos/default; aspas nos identificadores são equivalentes em PG) |
| Checksum | Calculado pelo Prisma do próprio arquivo em disco | ✅ `migrate status` sempre dará match (arquivos intocados em `93c4e66`) |
| Re-execução | **Sem unique em `migration_name`** no DDL oficial | ⚠️ Não é demonstravelmente idempotente → **guarda B2** |
| É a prática recomendada? | É exatamente o procedimento de *baselining* documentado pela Prisma para bancos existentes e recomendado na `AUDITORIA_MISSAO_6.md` §6.3 | ✅ |
| Escopo de escrita | Só na tabela de metadados `_prisma_migrations` | ✅ Nenhum dado de usuário/licença é alcançável |

---

## 8. Item 8 — Backup e comprovação de restauração

**Plano do 20.3 auditado, com 3 correções:**

1. **Permissão do arquivo:** o JSON de backup conterá dados reais (keyHash etc.) → **`chmod 600` obrigatório** em `/tmp/opencode/backup_pre_reconciliacao.json`. (O 20.3 pedia "redigir credenciais" — correto **apenas para conn-strings**; redigir dados de tabela quebraria a restauração. Redigir só URL/senha de conexão, nunca o conteúdo das tabelas.)
2. **Camada 1 (lógica):** `SELECT *` das 10 tabelas via Prisma Client → JSON com schema, contagens e SHA-256 registrados no relatório de execução.
3. **Camada 2 (física):** snapshot manual no painel do Supabase (ação do usuário) — é o caminho de restauração de verdade.

**Prova de restauração (item 8 — exigido pela missão, proposta para a missão de execução):**
- **Drill em transação descartável:** gerar os `INSERT` a partir do JSON e executá-los contra o **Postgres local** (`localhost:5432`, já em uso pelo backend) dentro de `BEGIN; ...; ROLLBACK;` usando **`CREATE TEMP TABLE`** com o mesmo shape — as temporárias desaparecem ao fim da sessão, nada persiste, mas **prova que os statements são executáveis e que as contagens batem (4/1/0/0/0)**.
- Critério de aceite do backup: (a) contagens idênticas à auditoria 20.2; (b) SHA-256 registrado; (c) round-trip do drill reproduz as mesmas contagens; (d) PKs únicas no JSON.
- Recuperação real: camada 2 (snapshot Supabase) + camada 1 (INSERTs) como plano B.

---

## 9. Item 9 — Rollback de cada etapa

| Etapa | Rollback | Perda de dados no rollback |
|---|---|---|
| A1/A2 | `ALTER TABLE "LicenseKey" DROP COLUMN IF EXISTS "maskedKey";` / `"username";` + `DROP INDEX IF EXISTS "LicenseKey_username_key";` | só valores escritos **após** a etapa (hoje: nenhum — colunas recém-criadas e `NULL`) |
| B1 | `ALTER TABLE "Device" DROP COLUMN IF EXISTS "lastIp";` | nenhum (coluna nova) |
| C1/C2 | `ALTER TABLE "Feature" DROP COLUMN IF EXISTS "status";` / `"deletedAt";` | nenhum (tabela vazia) |
| D1–D3 | `DROP TABLE IF EXISTS "UsernameToken";` (a FK morre junto; não toca em `LicenseKey`) | nenhum enquanto vazia; após uso, somente via backup |
| E1 | `DROP INDEX IF EXISTS "ResourceVersion_resourceId_version_key";` | nenhum (tabela vazia) |
| Baseline | `DELETE FROM _prisma_migrations;` ou `DROP TABLE IF EXISTS _prisma_migrations;` → volta ao estado "3 pendentes" | nenhum (só metadado) |
| Falha catastrófica | restauração pelos dois camadas do §8 | — |

Todas as reversões são aditivas inversas, sem `TRUNCATE`/`DELETE` de dados de negócio. **Nenhuma será executada sem autorização.**

---

## 10. Item 10 — Compatibilidade com o backend em produção

- O código em produção (linha `354ce23`, 17/10) usa Prisma Client gerado de um schema **anterior** às 7 diferenças. O Prisma Client emite `SELECT`/`INSERT` com **lista explícita de colunas** → colunas novas são invisíveis para ele.
- `ADD COLUMN` nullable (A1, A2, B1, C2) ⇒ INSERTs antigos seguem válidos (colunas ausentes recebem `NULL`).
- `ADD COLUMN status NOT NULL DEFAULT 'GREEN'` (C1) em tabela **vazia** ⇒ metadados apenas; e mesmo com linhas, o default preencheria.
- `CREATE TABLE UsernameToken` e índices novos ⇒ objetos que o código antigo nunca referencia.
- Nenhuma alteração de tipo, remoção, ou mudança de `ON DELETE/ON UPDATE` em estruturas existentes (conferido item 3 do 20.3: FKs existentes mantêm RESTRICT/CASCADE originais).
- **Conclusão:** a Etapa 3 (estrutura) é **100% backward-compatible** — pode (e deve) ocorrer **antes** do deploy do código novo (risco R4 do 20.3 mantido: estrutura primeiro, deploy depois). O erro `P2022 maskedKey` só desaparece quando o código novo for implantado.

**Compatibilidade Supabase/PostgreSQL:** `ADD COLUMN IF NOT EXISTS` (PG ≥ 9.6), `CREATE TABLE/INDEX IF NOT EXISTS`, múltiplos `NULL` em índice único, `TIMESTAMPTZ` — tudo suportado (Supabase = PG 15+). Uso da **conexão direta** (`DIRECT_URL`, porta 5432) obrigatório para DDL — já previsto no plano (o pooler 6543 é transaction-mode e inadequado para DDL).

---

## 11. Riscos residuais (após os ajustes)

| # | Risco | Severidade | Estado |
|---|---|---|---|
| R-a | Janela de baseline parcial + `migrate deploy` por terceiro | média | mitigado por **B2** (sequência + verificação + proibição de deploy) |
| R-b | D3 (FK) re-executada | baixa | mitigado por **A3** (guarda `pg_constraint`) |
| R-c | `resolve` duplicar linha (sem unique em `migration_name`) | baixa | mitigado por **B2** (contagem 3/3) |
| R-d | Alteração acidental de arquivo de migration após registro | baixa | proibido tocar em `prisma/migrations`; HEAD preservado em `8b93c9c` |
| R-e | Perda total (falha humana) | baixa | mitigado por §8 (2 camadas + drill) |
| R-f | Deploy do código antes da estrutura | alta se ocorrer | ordem fixada em §6 passo 7 |

---

## 12. Conclusão

**O plano da Missão 20.3 é tecnicamente APROVADO**, com os 4 ajustes obrigatórios (§5: guarda da FK, ordem do baseline, guarda dos `resolve`, reposicionamento das checagens de duplicata) e a inclusão do rollback por etapa (§9) e da prova de restauração (§8).

- **Item 5 respondido com precisão:** as **três** migrations têm conteúdo já coberto pelo SQL A–E (`0_init` → A/B/C1/D; `190000` → C2; `200000` → E1). A duplicação é **intencional e segura** porque nada é executado duas vezes: o SQL idempotente entrega, o `resolve` apenas registra. A única janela de risco (baseline parcial + deploy) é fechada pela guarda B2.
- **Nada foi executado nesta missão.** Nenhum SQL, nenhum backup, nenhum `resolve`/`deploy`, nenhuma migration criada ou alterada, nenhum commit/push. `.env`, `schema.prisma` e `prisma/migrations` intactos. Git `8b93c9c`, 9 alterações locais preservadas, backend PID 6909 ativo.

**Aguardando autorização explícita do usuário** para a missão de execução (backup → SQL A–E com guardas → validação → baseline → validação final).

---

*Relacionados:* `RELATORIO_MISSAO_20_3.md` (plano) · `RELATORIO_MISSAO_20_4.md` (este) · `AUDITORIA_MISSAO_6.md` §6 (baseline) · `RELATORIO_MISSAO_19_3.md`
