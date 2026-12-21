# RELATORIO — Contrato do Catálogo Dinâmico (Missão 17.2)

**Data:** 16/12/2026 · **Classificação final: PARCIAL** (contrato documentado e ordenação implementada/posta a prova; o iOS não foi compilado).

---

## 1. Contrato de `GET /config/published` (fonte da verdade)

O backend publica um snapshot em `AppConfig` (`id = 'default'`) serializado pelo controller `AdminConfigController.getPublished` (`backend/src/controllers/admin.controller.ts:453-464`).

Estrutura do payload:

```
{
  version: number,
  publishedAt: string,
  config: {
    tabs: [ { id, name, icon, order, elements: [ ... ] } ],
    hero: { imageUrl?, title, subtitle },
    theme: { background, cardBackground, textColor, secondaryText, buttonColor, accentColor, borderColor }
  }
}
```

Schema de validação: `appConfigSchema` (`backend/src/utils/validation.ts:75-127`). Elemento mínimo: `id`, `name`, `icon`, `type` (`toggle|action|info|card|separator`), `enabled`, `order`; `resourceId` é obrigatório quando `type == "action"`.

Campos adicionais publicados: `description?`, `version?`, `status?` (GREEN|YELLOW|RED), `sha256?`, `targetBundleId?`.

---

## 2. Mapeamento dos estados (o que distingue cada situação)

| Situação | Como o backend representa | Como o app iOS (estático) distingue |
|---|---|---|
| **Recurso publicado** | elemento presente no draft+published, `enabled: true` | botão "Executar"/"Atualizar", badge "Aplicado" quando aplicado |
| **Recurso temporariamente indisponível / desativado** | elemento presente, `enabled: false` (propagado por `Feature.enabled` e por desabilitar a categoria — Missão 17.1) | badge "Indisponível", toggle/acionável bloqueado |
| **Recurso removido definitivamente** | elemento **ausente** do draft+published (`ConfigService.removePatchElements`); `Feature.deletedAt` preenchido; recursos/versões/arquivos preservados | elemento some da UI; patch ainda aplicado no dispositivo → seção "REMOVIDOS DO CATÁLOGO" (Missão 17.1) |
| **Recurso que já foi aplicado localmente** | receipt em `.applied`/`.prepared` (não `.restored`) + chaves de persistência `ZrokPublishedProjectID_<resourceId>` | seção "REMOVIDOS DO CATÁLOGO" com botão Restaurar |
| **Em manutenção** | `status: "YELLOW"` | badge "Em manutenção"; execução bloqueada |
| **Em desenvolvimento** | `status: "RED"` | badge "Em desenvolvimento"; execução bloqueada |

**Teste que prova as três primeiras:** `backend/src/tests/catalog_states.test.ts` (3/3):
1. publicado → elemento presente, `enabled=true`;
2. `FeatureService.update(..., {enabled:false})` → elemento presente, `enabled=false`;
3. `FeatureService.delete(...)` → elemento ausente; feature com `deletedAt`.

---

## 3. Ordem publicada

O backend ordena tabs e elementos por `order` (fallback 0; empate por id) ao ler o config (`sortAppConfigOrder` em `data.service.ts`, chamada em `ConfigService.getConfig`). O painel reindexa `order` ao mover (`moveTab`/`moveElement` em `AppEditorView.tsx`). O iOS ordena por `order` ao aplicar a configuração (`sortedTabsByOrder` em `RemoteAppConfigSyncService.swift`).

**Teste:** `backend/src/tests/catalog_order.test.ts` (2/2) — tabs/elementos fora de ordem no array são retornados na ordem de `order`.

---

## 4. Cache e falhas de rede

- Falha de rede **não** grava cache (escrita só após validação completa).
- Cache é validado no carregamento (`loadCachedConfig` revalida com `validateCatalogStructure`; catálogo inválido é descartado).
- A ordenação também é garantida para cache legado (o iOS ordena ao aplicar).

---

## 5. O que NÃO está no contrato (conhecido)

- `hero.imageUrl` e `publishedAt` são publicados mas não lidos pelo iOS.
- `tabs[].order` e `elements[].order` são publicados e (desde esta missão) consumidos pela ordenação.

---

## 6. Classificação

**PARCIAL** — contrato documentado e ordenação implementada/posta a prova; consumo do `order` no iOS é por normalização estática (sem compilação).
