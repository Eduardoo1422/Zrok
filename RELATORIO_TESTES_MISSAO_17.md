# Relatório de Testes — Missão 17

**Data:** 15/12/2026 · **Rodada final de validação.**

---

## 1. Resultado global

| Componente | Comando | Resultado | Class. |
|---|---|---|---|
| Backend — testes | `cd backend && npm test` | **219/219** · 15 suítes | **APROVADO** |
| Backend — schema | `npx prisma validate` | válido 🚀 | **APROVADO** |
| Backend — tipos | `npx tsc --noEmit` | exit 0 | **APROVADO** |
| Painel — testes | `cd web && npm test` | **23/23** · 2 arquivos | **APROVADO** |
| Painel — tipos | `npx tsc -b` | exit 0 | **APROVADO** |
| Painel — build | `npx vite build` | 280.69 kB gzip 81.43 kB | **APROVADO** |

## 2. Evolução da suíte backend

| Rodada | Testes |
|---|---|
| Início da M17 | 196 |
| 13/12 (1ª rodada) | 210 |
| 15/12 (estado de licença + contrato) | 214 |
| **15/12 final (integridade de patches)** | **219** |

**15 suítes**, incluindo: `key_contract` (18), `patches_integrity` (5),
`license`, `missao14_contract`, `patch_lifecycle`, `live_integration_flow`, bot (31),
rate-limit (4), entre outras.

## 3. Detalhamento por teste novo (Etapa 6)

### 3.1 `key_contract.test.ts` — 18 testes
- **Comando:** `npx jest src/tests/key_contract.test.ts --forceExit`
- **Resultado:** **18/18 APROVADO**
- **Validou:** formato `ZROK-XXXXX-YYYYY`; payload antigo `{keyIdentifier,rawSecret}` →
  400 `INVALID_REQUEST`; fluxo criar→validar→registrar username; **todos** os estados
  (REVOKED/INACTIVE/PAUSED/EXPIRED); flip lazy persistido; contrato de erro tipado;
  registro com status.
- **Não validou:** execução em dispositivo iOS real (**NÃO COMPROVADO**).

### 3.2 `patches_integrity.test.ts` — 5 testes (NOVO nesta missão)
- **Comando:** `npx jest src/tests/patches_integrity.test.ts --forceExit`
- **Resultado:** **5/5 APROVADO**
- **Validou:**
  1. upload `.bin` com magic bytes **inválidos** → **400** (extensão não decide mais);
  2. upload `.bin` com magic bytes **válidos** → **200**;
  3. `/bootstrap` **público** sem expor `storageKey`;
  4. feature **arquivada** recusa `PUT {enabled:true}` → **409**;
  5. arquivado com `enabled` legado **não** é baixável → **404**.
- **Integração REAL:** PostgreSQL local + Express via supertest (sem mocks, sem rede
  externa, sem produção); cada teste cria/remove só os próprios dados.
- **Não validou:** comportamento do app iOS (**NÃO COMPROVADO**).

### 3.3 Painel — 23 testes
- **Comando:** `npm test` · `tsc -b` · `vite build`
- **Resultado:** **23/23 + tsc + build APROVADO**
- **Validou:** build/TS/upload/edição/publicação/remoção/erros no painel.

### 3.4 Testes pré-existente preservados
- `license.test.ts` — estados via HTTP (PAUSED/REVOKED 403).
- `missao14_contract.test.ts` — contrato YELLOW (download 200) **mantido**.
- 31 de bot · 4 de rate-limit.

## 4. Matriz — o que NÃO foi validado

| Item | Class. | Motivo |
|---|---|---|
| E2E navegador do painel | **NÃO COMPROVADO** | sem navegador no ambiente |
| E2E simulador/dispositivo iOS | **NÃO COMPROVADO** | sem Xcode/toolchain/dispositivo |
| E2E Telegram real | **PENDENTE** | sem `TELEGRAM_BOT_TOKEN` |
| Conexão Supabase produção | **BLOQUEADA** | tenant inexistente |
| IPA com correções | **PENDENTE** | exige `push` (autorização) |

## 5. Classificação da Etapa 6

**APROVADO** para backend e painel (integração real, sem mocks) ·
**NÃO COMPROVADO / PENDENTE** para iOS, navegador e Telegram.
