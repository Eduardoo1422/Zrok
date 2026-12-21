# RELATORIO — Catálogo Dinâmico (Missão 17.1)

**Data:** 16/12/2026 · **Classificação final: PARCIAL** (o que roda no backend/Língua TS foi comprovado por teste; o iOS não foi compilado).

---

## 1. Contexto

Com base na auditoria (subagente, leitura apenas) e nas evidências em `AUDITORIO_PRE_PUSH_17_1.md`, este relatório descreve o estado do catálogo dinâmico do iOS, o que já foi implementado nesta missão e o que permanece pendente.

**Premissas verificadas:** o catálogo publicado pelo backend é `GET /config/published` (endpoint público, sem auth), contrato validado por `appConfigSchema` (`backend/src/utils/validation.ts:75-127`). Ainda não há toolchain Swift no ambiente, então todas as mudanças iOS listadas são **edições estáticas**, com validação por revisão e brace check (não por compilação).

---

## 2. O que o backend publica (fonte da verdade)

Contrato `GET /config/published` (ver auditoria C7/C8):

```
{ version, publishedAt, config: { tabs: [ { id, name, icon, order, elements: [...] } ],
  hero, theme } }
```

Elementos possuem: `id`, `name`, `description?`, `icon`, `type` (toggle|action|info|card|separator),
`enabled`, `order`, `resourceId?` (obrigatório quando `type == "action"`),
`version?`, `status?` (GREEN|YELLOW|RED), `sha256?`, `targetBundleId?`.

O iOS consome `remoteTabs` e lê esses campos. **Lacunas documentadas** (aba do gap analysis):
- `tabs[].order` e `elements[].order` são publicados mas **não consumidos** pelo iOS.
- `hero.imageUrl` e `publishedAt` são publicados mas não lidos.

---

## 3. O que JÁ foi implementado nesta missão

| Requisito | Status | Evidência |
|---|---|---|
| Novos patches aparecem sem App Store | **PARCIAL** (satisfeito pela aba "Catálogo") | `ZrokPublishedTabsView` renderiza `remoteTabs`; gatilhos init/30s/foreground/manual |
| Categorias desabilitadas não aparecem como disponíveis | **CONCLUÍDO (backend)** | `PUT /admin/category/:id` → `ConfigService.syncCategoryAvailability`; 6/6 testes |
| Patches removidos não são oferecidos para download | **CONCLUÍDO (backend)** | remoção de elementos (`deletedAt`) + gate 404 no download |
| Patches já aplicados recebem tratamento seguro quando removidos | **CONCLUÍDA PARCIAL (iOS, estática)** | seção "REMOVIDOS DO CATÁLOGO" + restauração |
| Falhas de rede não corrompem o cache | **CONCLUÍDO (defesa)** | falha de rede não grava cache; **novo**: cache também é validado ao carregar |
| App distingue indisponível / removido / em manutenção | **PARCIAL** | indisponível (enabled=false), em manutenção (YELLOW), em desenvolvimento (RED) já existem; **removido** agora tem seção própria |

---

## 4. Achados remanescentes (PENDENTE)

### 4.1 Aba "Patches" hardcoded (crítico)
`SwagFunctionsView` lista 6 patches fixos (`hs_alto` … `hs_saci`) com `resourceName` literais e carrega os `.3105` do bundle (`Bundle.main`). Esses 6 pacotes **não existem no backend** (verificação: nenhum deles entre as 73 features do banco local) — substituí-la pelo catálogo exigiria publicar os 6 no backend primeiro e, mesmo assim, reescrever a aplicação de patches sem compilador.

### 4.2 Ordenação ignorada
`order` publicado mas ignorado (tabs e elementos renderizados na ordem do array).

### 4.3 Sem tombstone no catálogo
O backend remove o elemento (sumindo do JSON); a distinção "removido" passou a ser feita na iOS (seção "REMOVIDOS DO CATÁLOGO"), sem campo `deletedAt`/`removedAt` no contrato.

### 4.4 Versão só entra no catálogo com re-publicação
`POST /admin/resource/:id/version` não chama `publishPatchElement`; nova versão exige re-publicação explícita.

### 4.5 `enabled=false` em `type == "toggle"` (parcialmente corrigido nesta missão)
`initializeToggleStates()` agora sincroniza com `enabled` a cada atualização; o bloqueio de execução por YELLOW/RED vale apenas para `type == "action"`.

### 4.6 MockFeatureRepository (segundo catálogo hardcoded)
`MockFeatureRepository` (aimbot/visual, "Aim Assist", "No Recoil", "Hologram Vision") é default de `ZrokFeatureManager`, independente do catálogo.

---

## 5. Mudanças de iOS (esta missão) — resumo

| Arquivo | Mudança |
|---|---|
| `Zrok/RemoteAppConfigSyncService.swift` | `loadCachedConfig()` valida o cache com `validateCatalogStructure` e descarta catálogo inválido |
| `Zrok/ZrokPublishedTabsView.swift` | estados de órfãos; `loadOrphanedReceipts()`; seção "REMOVIDOS DO CATÁLOGO"; alerta de restauração de órfão; persistência `ZrokPublishedName_<resourceId>`; `initializeToggleStates()` sincroniza `enabled` a cada atualização |

Tudo isso **sem compilador** — não foi compilação testada.

---

## 6. Testes

| Comando | Resultado |
|---|---|
| `cd backend && npm test` | ✅ **225/225** (16 suites), incluindo `category_propagation` (6) |
| `cd web && npm test` | ✅ **23/23** |
| `cd backend && npx tsc --noEmit` | ✅ exit 0 |

---

**Classificação:** **PARCIAL** — backend propagação de categoria CONCLUÍDO; iOS estático (cache + órfãos) CONCLUÍDA PARCIAL.
