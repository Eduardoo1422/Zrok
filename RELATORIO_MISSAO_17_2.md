# RELATORIO — Missão 17.2: Conclusão do Catálogo Dinâmico e Eliminação Controlada do Hardcode no iOS

**Data:** 16/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Branch:** `fix/missao-9-licencas-e-estabilidade` @ `afdbb71` (== `origin/main`)
**Regra respeitada:** sem commit, push, merge, deploy ou publicação de IPA.

**Relatórios auxiliares:**
- `AUDITORIA_RECURSOS_HARDCODED_17_2.md` — Etapa 1 (auditoria dos 6 recursos)
- `RELATORIO_CONTRATO_CATALOGO_17_2.md` — contrato e mapeamento de estados
- `CONTINUIDADE_MISSAO_17_2.md`

---

## 1. Resumo executivo

Esta missão concluiu as pendências restantes do catálogo dinâmico **sem apagar funcionalidades existentes**:

1. **Auditoria dos 6 recursos hardcoded** → todos classificados como **C** (não podem ser migrados sem implementação adicional: não existem no backend e seus payloads precisam de decodificação).
2. **Ordem publicada** → implementada ponta a ponta: painel já tinha controles de mover (reindexa `order`); backend agora ordena tabs/elementos por `order` ao servir o config; iOS ordena por `order` ao aplicar. Teste novo: 2/2.
3. **Estados do catálogo** → contrato mapeado e provado por teste (3/3): publicado / indisponível (enabled=false) / removido definitivamente (elemento ausente).
4. **Os 6 recursos hardcoded foram preservados** (não foram apagados).

**Classificação geral: PARCIAL** (o que roda no backend/Língua TS foi comprovado; o iOS não foi compilado).

---

## 2. O que foi efetivamente implementado

| Item | Implementação | Evidência |
|---|---|---|
| Ordenação do backend | `sortAppConfigOrder` em `ConfigService.getConfig()` ordena `draft` e `published` por `order` | `catalog_order.test.ts` 2/2 |
| Ordenação no iOS | `sortedTabsByOrder` em `RemoteAppConfigSyncService.applyConfiguration` ordena tabs e elementos | revisão estática |
| Estados do catálogo | teste `catalog_states.test.ts` 3/3 (publicado / indisponível / removido) | 3/3 |
| Auditoria dos 6 recursos | `AUDITORIA_RECURSOS_HARDCODED_17_2.md` | — |

O painel já tinha os controles "Mover ↑/↓" (`moveTab`/`moveElement` reindexam `order`).

## 3. O que foi apenas analisado

- Migração dos 6 recursos hardcoded (classificação C em todos).
- Consumo de `hero.imageUrl` e `publishedAt` (publicados, não lidos).
- Tombstone explícito no JSON (o contrato distingue por presença/ausência do elemento + `Feature.deletedAt`).

## 4. Testes executados

| Comando | Resultado |
|---|---|
| `backend: npm test` | ✅ **230/230** (18 suites) |
| `backend: npx tsc --noEmit` | ✅ exit 0 |
| `web: npm test` | ✅ **23/23** |
| `web: npx tsc -b` | ✅ exit 0 |
| iOS | não compilado (sem toolchain) — revisão estática |

## 5. Situação individual dos seis recursos

Todos classificados **C** (ver `AUDITORIA_RECURSOS_HARDCODED_17_2.md`). Todos permanecem funcionais via `SwagFunctionsView`.

## 6. Pendências

1. **Compilação dos Swift modificados** (cache validation, órfãos, ordenação) — sem toolchain Swift.
2. **Migração dos 6 recursos** — requer publicação no backend + decodificação dos pacotes.
3. **Push** das alterações (inclui os novos testes e relatórios).
4. Supabase produção (bloqueada).

---

**Classificação final da Missão 17.2: PARCIAL.**
