# RELATÓRIO — MISSÃO 17.1: Gate de Segurança Pré-Publicação e Catálogo Dinâmico

**Data:** 16/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Branch:** `fix/missao-9-licencas-e-estabilidade` @ `afdbb71` (== `origin/main`)
**Regra respeitada:** sem commit, push, deploy ou descarte de alterações.

**Relatórios auxiliares:**
- `AUDITORIO_PRE_PUSH_17_1.md` (auditoria pré-push)
- `RELATORIO_CATALOGO_DINAMICO_17_1.md`
- `CONTINUIDADE_MISSAO_17_1.md`

---

## 1. Resumo executivo

Esta missão consolidou o que ficou pendente da rodada 15/12/2026:

1. **Auditoria pré-push** (83 alterações, segredos, artefatos, deps, workflows) → `AUDITORIO_PRE_PUSH_17_1.md`.
2. **Correções de runtime testáveis**: propagação de **categoria desabilitada** ao catálogo publicado, **validação da cache do iOS** e tratamento de **patch aplicado que foi removido do catálogo**.
3. **Sem toolchain Swift** → nenhuma mudança iOS foi compilada; todas as mudanças iOS são edições estáticas (validadas por revisão + brace check), e a compilação permanece **PENDENTE**.

**Classificação geral: PARCIAL** (o que é comprovável em Linux foi comprovado e corrigido; o iOS não foi compilado).

---

## 2. O que foi implementado (em ordem de prioridade)

### 2.1 Backend — propagação de categoria ao catálogo publicado (CONCLUÍDO, 6/6 testes)

Requisito: *"Categorias desativadas não devem continuar aparecendo como disponíveis"*.

O backend só tinha `POST /admin/category` e `GET /admin/category` — **não existia forma de desabilitar uma categoria**, e nada lia `Category.enabled` no snapshot publicado. Ou seja: o app iOS mostraria o patch como "disponível" enquanto o gate de download respondia 404.

Mudanças:
- `backend/src/utils/validation.ts` → novo `categoryUpdateSchema` (parcial: `name?`, `slug?`, `enabled?`).
- `backend/src/services/data.service.ts` → `CategoryService.update` (404 se inexistente; propaga) e `ConfigService.syncCategoryAvailability(category)` que recalcula o `enabled` de cada elemento vinculado (feature do categoria) a partir da fonte de verdade: `category.enabled && feature.enabled && !deletedAt`.
- `backend/src/controllers/admin.controller.ts` → `AdminCategoryController.update` (rejeita corpo vazio com 400).
- `backend/src/routes/api.routes.ts` → `PUT /admin/category/:id`.

Comportamento:
- Desabilitar a categoria → elementos vinculados em draft+published ficam `enabled: false` e `publishedVersion` incrementa.
- Reabilitar → o estado volta a ser o da **feature** (não força `true`).
- Feature desabilitada continua `false` mesmo com a categoria habilitada.

Testes (`backend/src/tests/category_propagation.test.ts`, **6/6**): corpo vazio → 400; id inexistente → 404; desabilitar → elemento `enabled=false` + versão incrementada; reabilitar → elemento volta ao estado da feature; feature desabilitada → continua `false`; gate de download recusa (404) enquanto a categoria está desabilitada.

Painel: `updateCategory` em `web/src/services/api.ts` e botão **Disable/Enable** por categoria em `CategoriesView.tsx` (coluna "Availability").

### 2.2 iOS — cache do catálogo validado ao carregar (CONCLUÍDO, estático)

`RemoteAppConfigSyncService.loadCachedConfig()` agora roda `validateCatalogStructure` no cache: um cache truncado/restaurado é **descartado** (chaves removidas, `lastError` registrado) em vez de aplicado.

### 2.3 iOS — patch aplicado que foi removido do catálogo (CONCLUÍDA parcial, estática)

Requisito: *"Patches já aplicados devem receber tratamento seguro quando forem removidos do catálogo."*

O backend remove o elemento do `config/published` (`deletedAt`), mas o iOS só carregava recibos iterando os elementos **presentes** → o patch ficava aplicado no dispositivo e fora de qualquer UI de reversão.

Mudanças em `ZrokPublishedTabsView.swift`:
- Novo estado `orphanReceipts`/`orphanNames` + `loadOrphanedReceipts()`: varre as chaves `ZrokPublishedProjectID_*` e reporta como **órfãos** (resourceId ausente do catálogo) aqueles cujo recibo está em `.applied`/`.prepared` (`latestReceipt` já filtra restaurados).
- Nova seção **"REMOVIDOS DO CATÁLOGO"** no corpo, com nome (`ZrokPublishedName_<resourceId>`, persistido no momento da aplicação; fallback "Patch removido do catálogo" para aplicações legadas) e botão **Restaurar**.
- Alerta de confirmação + restauração limpa as chaves de persistência (`ProjectID`/`Version`/`Name`).
- Ao aplicar um patch pelo catálogo, o nome do elemento passa a ser persistido (`ZrokPublishedName_<resourceId>`).

Nota: o patch que já foi **restaurado** não aparece como órfão (`latestReceipt` filtra `.restored`).

### 2.4 iOS — toggles do catálogo sincronizados com `enabled` (CONCLUÍDA parcial, estática)

`initializeToggleStates()` agora sincroniza `toggleStates[id] = enabled` a cada atualização do catálogo, para que desabilitar uma categoria/feature (2.1) seja refletido imediatamente no toggle.

---

## 3. O que NÃO foi alterado (e por quê)

- **Aba "Patches" hardcoded** (`SwagFunctionsView`, 6 patches + `.3105` no bundle): substituí-la exigiria remover funcionalidades (os 6 pacotes **não existem no backend** — ver abaixo) e reescrever a aplicação de patches sem compilador. **Registrada como pendente**; o requisito "novos patches aparecem sem App Store" já é atendido pela aba "Catálogo".
- **Consumo de `order`** (tabs/elementos): os campos `tabs[].order` e `elements[].order` são publicados pelo backend mas o iOS os ignora (renderiza na ordem do array). Mudança pequena, mas sem compilador.
- **Tombstone de remoção no JSON** (`deletedAt` no elemento): a distinção "removido" agora é feita na iOS (seção "REMOVIDOS DO CATÁLOGO"), sem alterar o contrato do backend.
- **`status`/`enabled` em elementos `type != action`**: o bloqueio de execução por YELLOW/RED existe apenas para `action`; para toggles a `enabled=false` já reflete no `initializeToggleStates` (2.4).

---

## 4. Classificações

| Item | Classificação | Evidência |
|---|---|---|
| Propagação de categoria desabilitada (backend) | **CONCLUÍDO** | 6/6 testes |
| Cache do catálogo validado ao carregar (iOS) | **CONCLUÍDO** (estático) | revisão |
| Patch aplicado + removido: tratamento seguro (iOS) | **CONCLUÍDA PARCIAL** (estático) | revisão + brace check |
| Toggles sincronizados com `enabled` (iOS) | **CONCLUÍDA PARCIAL** (estática) | revisão |
| Aba "Patches" hardcoded substituída | **PENDENTE** | perde os 6 pacotes não presentes no backend; exige decisão de produto |
| Consumo de `order` | **PENDENTE** | sem compilador |
| Compilação do iOS | **PENDENTE** | sem toolchain Swift no ambiente |

---

## 5. Regressão final

| Comando | Resultado |
|---|---|
| `backend: npm test` | ✅ **225/225** (16 suites) |
| `backend: npx tsc --noEmit` | ✅ exit 0 |
| `backend: npx prisma validate` | ✅ (sem mudanças de schema nesta missão) |
| `web: npm test` | ✅ **23/23** |
| `web: npx tsc -b` | ✅ exit 0 |
| `web: npx vite build` | ✅ build ok |

---

**Nenhum commit, push ou deploy. Nenhuma alteração descartada.**
