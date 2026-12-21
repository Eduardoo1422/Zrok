# Relatório — Sistema Dinâmico de Patches (Missão 17)

**Data:** 15/12/2026 · **Escopo:** fluxo painel → backend → storage → catálogo → iOS,
estados de disponibilidade, remoção vs cache, transações/rollback.
**Classificação final:** **PARCIAL** (correções reais aplicadas e testadas; 2 achados
críticos do iOS exigem build + dispositivo para validar).

---

## 1. Auditoria do fluxo (Etapa 3)

| Etapa | Estado | Evidência |
|---|---|---|
| Painel → backend | **OK** | `PatchesView.tsx` → `api.ts` → `/admin/feature`, `/admin/resource`, `/admin/patch/:id/publish` |
| Upload → storage | **OK** | magic bytes, SHA-256, escrita atômica tmp+rename, anti path-traversal (`data.service.ts:175-196`) |
| Storage → catálogo | **OK** | publish verifica **arquivo + SHA antes** de alterar o catálogo (`admin.controller.ts:184-215`) |
| Catálogo → iOS | **OK** | iOS lê `/config/published`, valida estrutura, confere SHA antes de decodificar |
| Remoção | **PARCIAL** | soft delete remove elementos do catálogo e preserva resources/arquivos |

## 2. Estados de disponibilidade (Disponível / Em manutenção / Desativado)

Dois eixos separados e **agora coerentes entre painel/backend/iOS**:

- `status` (GREEN/YELLOW/RED) + `enabled` booleano (`Desativado`).
- **YELLOW (Em manutenção):** contrato M14 **test-pinado** → backend **serve** o download
  (`missao14_contract.test.ts:624`), o app iOS **bloqueia a execução**.
  → **Correção aplicada:** rótulos do painel alinhados com a realidade
  (`"execução bloqueada no app"`), em vez de prometer "execução permitida com aviso"
  que o app não cumpre.
- **RED:** backend recusa download com **409**; iOS mostra "Em desenvolvimento".
- **Desativado (`enabled=false`):** backend **404**; iOS mostra "Indisponível".

## 3. Correções reais aplicadas (backend)

### 3.1 Magic bytes sempre validados — **CORRIGIDO**
- **Antes:** a checagem `3105PATCH\0` só rodava se o nome terminasse em `.3105`
  (`admin.controller.ts:254,336`) — um `.bin`/`.zip` passava direto para o storage.
- **Agora:** incondicional nos dois pontos de upload.
- **Teste:** `patches_integrity.test.ts` → `.bin` inválido **400** · `.bin` válido **200**.

### 3.2 Feature arquivada não pode ser re-habilitada — **CORRIGIDO**
- **Antes:** `FeatureService.update` não guardava `deletedAt` → `PUT {enabled:true}` numa
  arquivada fazia o patch voltar a ser **baixável por id direto**, invisível no painel.
- **Agora:** guarda `409 'Feature is archived — restore it before editing'` +
  **defesa em profundidade** no gate de download (`deletedAt` → 404).
- **Testes:** 2 (409 no PUT · 404 no download).

### 3.3 `GET /bootstrap` não vaza `storageKey` — **CORRIGIDO**
- **Antes:** endpoint **público** devolvia o caminho interno de storage de todos os
  resources.
- **Agora:** sanitização remove `storageKey` de resource e versão.
- **Teste:** resposta do `/bootstrap` público **não contém `storageKey`** em nenhuma
  profundidade.

## 4. Transações / rollback (Etapa 4) — **APROVADO**

| Mecanismo | Evidência |
|---|---|
| Upload: rollback de DB em falha | `admin.controller.ts:284-288` (upload), `:361-364` (versão) |
| Versão: validação **antes** de tocar storage | `admin.controller.ts:321-326` |
| Re-check dentro de transação + 409 em duplicata | `admin.controller.ts:368-380` |
| `@@unique([resourceId, version])` | `schema.prisma:100-134` |
| Journal iOS `prepared/applied/rolledBack/restored` com SHA de backup | `PatchTransaction.swift:30-45` |
| SHA conferido **antes** de aplicar; mismatch descarta bytes | `ZrokPatchDownloadManager.swift:239-247` |

## 5. Achados NÃO corrigidos (registrados)

| # | Achado | Class. | Motivo da não correção |
|---|---|---|---|
| 1 | Catálogo **hardcoded** no iOS: 6 patches fixos + `.3105` no bundle, na tab "Patches" (`SwagFunctionsView.swift:5-12`) | **QUEBRADO** | exige reestruturação de UI + **compilador Swift** (indisponível) + build/dispositivo |
| 2 | Desabilitar **categoria** não propaga ao catálogo publicado (sync espelha só feature) | **QUEBRADO** | requer novo endpoint + UI + publicação; escopo grande, sem E2E |
| 3 | Patch **removido** some do catálogo mas permanece aplicado no aparelho; entrada de "Restaurar" também some | **QUEBRADO** | requer mudança no iOS (recibos fora do catálogo) — sem compilador |
| 4 | iOS **não valida tamanho** (`fileSize` não é publicado no catálogo) | **NÃO COMPROVADO** | alteração em 2 lados + build |
| 5 | Backend não correlaciona **dispositivo × patch aplicado** (audit sem `deviceIdentifier`) | **PARCIAL** | requer endpoint novo de report + painel |
| 6 | Cache de hashes antigos nunca podado | **PARCIAL** | baixa severidade, sem poda implementada |

## 6. Testes

| Comando | Resultado | Validou | Não validou |
|---|---|---|---|
| `npx jest src/tests/patches_integrity.test.ts` | **5/5** | magic bytes, arquivado (409/404), bootstrap sem storageKey | — |
| `npm test` (backend) | **219/219** (15 suítes) | regressão integral | iOS/dispositivo |
| `npm test` (painel) | **23/23** | UI do painel | — |

**Classificação:** **PARCIAL** — backend/storage/catálogo comprovados; o lado iOS tem
achados críticos registrados como pendentes de build + dispositivo.
