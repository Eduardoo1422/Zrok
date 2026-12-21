# Relatório Final — Missão 28 (ORIGEM DOS RESÍDUOS, ISOLAMENTO DE TESTES, CORREÇÃO DO BOOTSTRUP E PLANO DE LIMPEZA)

**Data:** 2026-12-21
**Branch:** `build/missao-19-ipa` · **HEAD:** `8b93c9c014c93a0391d3d1e7d756e9a802905e38` (inalterado — nenhum commit foi feito)
**Escopo:** corrigir a origem dos resíduos de dados sintéticos, isolar os testes do banco de produção, corrigir o `GET /bootstrap`, investigar `live-test.3105`, `validacao.3105` e o arquivo órfão, e preparar (sem executar) o plano de limpeza do banco.

---

## 1. Estado inicial do projeto

- Branch `build/missao-19-ipa`, HEAD `8b93c9c014c9`, com ~72 entradas já existentes em `git status --porcelain` (alterações acumuladas das Missões 19–27, sem commit — comportamento mantido).
- Backups das Missões 21, 23, 24, 25, 26 e 27 verificados íntegros antes de qualquer alteração.
- Contagens do banco de produção (`zrokdb`) no início: **106 categorias / 107 features / 106 recursos / 106 versões** (idênticas ao final da Missão 27; diff de IDs com o dump da Missão 27 = 0).
- REGRA ZERO respeitada em toda a missão: sem `git reset --hard`, sem `git clean -fd`, sem checkout destrutivo, sem commit, push, deploy ou migration destrutiva.

## 2. Backup criado e SHA-256

| Artefato | Caminho | SHA-256 |
|---|---|---|
| Estado atual (tar.gz) | `/home/guest/backups_missao_28/backup_missao_28_estado_atual_20261220.tar.gz` | `170bbceb335b36283fcafdafe210883a2b05336ff0aa778c0c88ebbfbc47c4fa` |
| Dump do banco (JSON) | `/home/guest/backups_missao_28/db_dump_missao_28.json` | `5d84db650e1306c90cf12115cd121d59f7de5b9df09a200ffd59941e0ca853db` |

- Dump contém 106/107/106/106 registros (categorias/features/recursos/versões).
- SHAs reconfirmados ao final da missão — backups inalterados (rollback garantido).

## 3. Diagnóstico completo

Origem definitiva de cada resíduo (confirmada por código + banco + arquivos):

| Resíduo | Origem | Mecanismo |
|---|---|---|
| 104 categorias "Integration Test Category" + 104 features "Test Aimbot Pro" + 104 recursos/versões `test-patch.3105` | `backend/src/tests/live_integration_flow.test.ts` (~104 execuções) | `afterAll` tentava deletar só feature→category (sem resource/version/storage) e engolia erros com `try{}catch{}`; FK RESTRICT da feature para resource fazia a exclusão falhar silenciosamente |
| `live-test.3105` + feature "Live Aimbot Pro" + categoria "Live Audit Category" | `backend/src/scripts/run_live_integration.ts` | `process.exit(1)` no `catch` matava o processo **antes** do `finally` de limpeza |
| Cadeia HTTP Audit (categoria/feature), arquivo órfão `0eb50c9c…` | `backend/src/scripts/run_http_integration_audit.ts` | Mesmo mecanismo: `process.exit(1)` no `catch` antes do `finally` |
| `validacao.3105` + feature "Validação 17.9" (arquivada) | Missão 17.9 (histórico legítimo) | **Preservado** — não é resíduo |

## 4. Problemas encontrados

1. **Testes gravavam no banco de produção**: `src/tests/setup.ts` forçava `DATABASE_URL` para `zrokdb` (o mesmo banco da produção) e `src/db/index.ts` instanciava `PrismaClient` sem override.
2. **Cleanup do teste não-confiável**: sem rastreio de IDs, ordem de dependência errada, erros silenciados.
3. **Scripts de auditoria com `process.exit(1)` no `catch`**: `finally` nunca rodava → resíduos `live-test`/`HTTP Audit`.
4. **`GET /bootstrap` sem validação de integridade**: `FeatureService.getAll()` filtrava só `enabled`/`deletedAt`/categoria — apresentava como "disponível" recurso sem arquivo, sem versão ou com SHA divergente (falsas disponibilidades).
5. **Execução em paralelo no mesmo banco**: suítes jest em workers concorrentes no `zrok_test` causavam corrida (41 falhas espúrias ao rodar sem `--runInBand`).
6. **Painel web consumindo o catálogo público**: `FeaturesView`/`ResourcesView` usavam `getBootstrap()` (endpoint público) em vez do listing admin.

## 5. Correções realizadas

1. **Isolamento do banco de teste** (`backend/src/tests/setup.ts`):
   - testes rodam agora contra banco dedicado `zrok_test` (criado nesta missão com as 3 migrations do Prisma);
   - `TEST_DATABASE_URL` permite apontar para outro banco de teste;
   - **guard de segurança**: o setup lança erro se o nome do banco de teste não contiver "test" — impossível a suíte gravar em banco não identificado como teste.
2. **Cleanup confiável do `live_integration_flow.test.ts`**: rastreio de todos os IDs criados (category/feature/resource/storageKey), exclusão em ordem de dependência (ResourceVersion → Resource → Feature → Category → arquivo via `StorageService.deleteFile`), roda mesmo com falha intermediária e **reporta** falhas de limpeza (nunca silencia).
3. **Correção dos scripts** (`run_live_integration.ts`, `run_http_integration_audit.ts`): removido `process.exit(1)` do `catch`; código de saída via `exitCode` + `process.exit` **após** o `finally`; falhas de limpeza reportadas e elevam o exit code.
4. **Bootstrap só com conteúdo íntegro**:
   - novo helper `verifyVersionIntegrity(versionRow)` em `data.service.ts` (storageKey presente + arquivo legível via driver + tamanho + SHA-256) — fonte única, reutilizada pelo catálogo publicado (`ConfigService.verifyPublishedElement`) e pelo bootstrap;
   - novo `FeatureService.getAvailableForBootstrap()`: mantém o MESMO contrato de `getAll` (iOS/painel preservados), descarta recursos sem versão íntegra e features que fiquem sem nenhum recurso válido;
   - `FeatureController.bootstrap` passa a usar o novo método.
5. **Painel web usa listing admin**: `FeaturesView.tsx` e `ResourcesView.tsx` trocaram `getBootstrap()` por `getFeatures()` (`GET /admin/feature`), que lista também desabilitadas/arquivadas — necessário para o painel gerenciar.
6. **Execução determinística dos testes**: `npm test` do backend agora roda com `--runInBand` (banco de teste único compartilhado não tolera workers concorrentes).

## 6. Arquivos modificados / criados

**Modificados:**
- `backend/src/tests/setup.ts` (isolamento + guard)
- `backend/src/tests/live_integration_flow.test.ts` (cleanup confiável)
- `backend/src/services/data.service.ts` (`verifyVersionIntegrity`, `getAvailableForBootstrap`, refactor de `verifyPublishedElement`)
- `backend/src/controllers/api.controller.ts` (`FeatureController.bootstrap`)
- `backend/src/scripts/run_live_integration.ts` (exit após finally + reporte)
- `backend/src/scripts/run_http_integration_audit.ts` (idem)
- `backend/package.json` (`test` → `--runInBand`)
- `web/src/components/views/FeaturesView.tsx` (usa `getFeatures`)
- `web/src/components/views/ResourcesView.tsx` (idem)

**Criados:**
- `backend/src/tests/bootstrap_catalog.test.ts` (8 testes do catálogo público)
- `backend/src/tests/cleanup_failure_injection.test.ts` (injeção de falha, sob flag `M28_INJECT_FAILURE=1`)
- `backend/src/scripts/cleanup_synthetic_missao28.ts` (limpeza idempotente, dry-run por padrão)
- `docs/limpeza_missao_28/ids_sinteticos.json` (421 IDs exatos)
- `docs/limpeza_missao_28/preview_limpesa.sql` (SQL de pré-visualização)
- Banco de dados `zrok_test` (isolado, com migrations aplicadas)
- Este relatório: `docs/RELATORIO_FINAL_MISSAO_28.md`

## 7. Testes executados e resultados

| Verificação | Resultado |
|---|---|
| `npx tsc --noEmit` (backend) | ✅ exit 0, sem erros |
| `npm test` (backend, `--runInBand`) | ✅ **23 suítes, 296 testes passando**, 1 skipped, 0 falhas |
| `npm test` (web, vitest) | ✅ 4 arquivos, **43 testes passando** |
| Suíte em paralelo (sem `--runInBand`) | ⚠️ 41 falhas espúrias por corrida no banco — corrigido com `--runInBand` |
| `bootstrap_catalog.test.ts` | ✅ 8/8 (sem arquivo, desabilitada, arquivada, SHA divergente, sem versão, íntegra, storage falho, contrato) |
| Estabilidade: `live_integration_flow.test.ts` × 5 | ✅ 5/5 passando; contagens do `zrok_test` estáveis em **1/1/1/1** após cada execução (zero acúmulo) |
| Resíduos pós-suíte no `zrok_test` | ✅ nenhum (apenas semente de validação preservada); storage de testes vazio |

## 8. Testes reais realizados (validação do plano de limpeza em ambiente isolado)

1. **Dry-run no banco real (somente leitura)**: `npx ts-node src/scripts/cleanup_synthetic_missao28.ts` → confirmou 421 IDs, contagens 106/107/106/106 e presença dos preservados ("Validação 17.9", `validacao.3105`, "Live Audit Category"). **Nenhuma alteração executada.**
2. **Aplicação isolada no `zrok_test`**: com dados sintéticos espelhando os grupos reais + preservados, `--apply --allow-db=zrok_test` removeu exatamente 4 categorias / 5 features / 4 recursos / 4 versões, deixando 1/1/1/1 (só o preservado). Registros preservados intactos antes e depois.
3. **Idempotência**: segunda execução do `--apply` removeu 0/0/0/0 — nada mudou.
4. **Proteção de banco**: execução com `--allow-db=zrok_test` apontando para `zrokdb` foi **recusada**.
5. **Injeção de falha** (`M28_INJECT_FAILURE=1`): `it` falhou de propósito na fase intermediária; o `afterAll` rodou mesmo assim, limpou 100% dos dados da execução e o banco ficou sem resíduos (0 leftovers). Sem a flag, a suíte é ignorada e não afeta `npm test`.

## 9. Integrações verificadas (contrato iOS/painel)

- `GET /api/v1/bootstrap` mantém o formato exato consumido pelo app (`ZrokFeature.swift`/`ZrokPatchDownloadManager.swift` usam `sha256`, `targetBundleId`, `targetRelativePath`) e pelo painel: `{ features: [{ …, resources: [{ …, versions: […] }] }] }`, **sem vazar `storageKey`** em nenhuma profundidade (testado).
- O app iOS continua consumindo `/config/published` (inalterado) — a correção do bootstrap não altera esse fluxo.
- Troca `getBootstrap` → `getFeatures` no painel usa endpoint admin já existente (`GET /admin/feature`), coberto pelos testes do web (43/43).

## 10. Situação do Supabase

- Bucket `zrok-external-patches`: **0 objetos** — nenhum teste criou nem deixou objeto remoto (verificado via API listando o bucket).
- Chaves (`SUPABASE_SERVICE_ROLE_KEY` etc.) nunca expostas em relatórios, logs ou git.
- Driver ativo permanece `local` (padrão); driver `supabase` coberto por teste próprio.

## 11. Situação do banco (produção `zrokdb`)

- **INALTERADO pela Missão 28.** Contagens finais: 106 categorias / 107 features / 106 recursos / 106 versões.
- Diff de IDs contra o dump do backup da Fase 0: **added 0 / removed 0** em todas as tabelas.
- A limpeza real **NÃO foi executada** (aguarda autorização — ver seção 13).

## 12. Situação do banco de testes (`zrok_test`)

- Criado nesta missão (`CREATE DATABASE zrok_test`) com as 3 migrations do Prisma aplicadas (0_init, feature_deleted_at, resource_version_unique).
- Tabelas: AppConfig, AuditLog, Category, Device, Feature, LicenseKey, Resource, ResourceVersion, User, UsernameToken.
- É o único banco usado pela suíte; guard no `setup.ts` impede apontar para banco sem tag "test".
- Estado final: 1/1/1/1 (semente de validação dos preservados) — descartável a qualquer momento.

## 13. Plano de limpeza — NÃO EXECUTADO (aguarda autorização)

Artefatos entregues para aprovação (somente leitura):
- `docs/limpeza_missao_28/ids_sinteticos.json` — **421 IDs exatos**:
  - **Grupo A** (teste `live_integration_flow`): 104 categorias + 104 features + 104 recursos + 104 versões;
  - **Grupo B** (`run_http_integration_audit`): 1 categoria + 1 feature (0 recursos — o recurso nunca persistiu);
  - **Grupo C** (`run_live_integration`): 1 feature "Live Aimbot Pro" + 1 recurso `live-test.3105` + 1 versão — **a categoria "Live Audit Category" NÃO entra** (hospeda a feature preservada "Validação 17.9");
  - **Preservados**: feature `7f248a8b…` ("Validação 17.9"), recurso `96923fcc…` (`validacao.3105`), versão `d873772a…`, categoria `77055305…` ("Live Audit Category") — interseção limpeza×preservar = **0** (verificado).
- `docs/limpeza_missao_28/preview_limpesa.sql` — SQL de pré-visualização com contagens antes/depois esperadas (depois: 1/1/1/1).
- `backend/src/scripts/cleanup_synthetic_missao28.ts` — script idempotente, **dry-run por padrão**, exige `--apply` + `--allow-db=<substring>`; valida presença dos preservados antes e depois e aborta se qualquer um for afetado.

**Comando de execução (somente após autorização explícita):**
```bash
cd backend && npx ts-node src/scripts/cleanup_synthetic_missao28.ts --apply --allow-db=zrokdb
```
Resultado esperado: 105 categorias / 106 features / 105 recursos / 105 versões removidos; resto: 1 categoria, 1 feature, 1 recurso, 1 versão.

## 14. Investigação: `live-test.3105`, `validacao.3105` e arquivo órfão

- **`live-test.3105`** (recurso `103c6080…`, feature `e1a8e317…` "Live Aimbot Pro", status RED): sem referências em AppConfig (0) nem AuditLog (0); arquivo local `backend/uploads/8a430607-…` (53 bytes, sha `5478fe46…`). É dado sintético do script `run_live_integration.ts` → **candidato a limpeza (Grupo C)**, condicionado a confirmar que nenhum cliente real o consome (status RED já o oculta do catálogo público).
- **`validacao.3105`** (recurso `96923fcc…`, feature `7f248a8b…` "Validação 17.9", arquivada em 2026-12-17): da Missão 17.9, arquivo `backend/uploads/fdba486a-…` (82 bytes). **Preservada** (histórico legítimo; arquivada, portanto fora do catálogo público).
- **Arquivo órfão `backend/uploads/0eb50c9c-0a32-45b4-85aa-04b9e82df021`** (27 bytes, sha `e7dec2f5…`, payload `3105PATCH\0{"httpTest":true}`): **0 referências** no banco (nenhuma `ResourceVersion.storageKey`, nenhum `Resource.id` correspondente) — provada ausência de dependências. É o arquivo que o `run_http_integration_audit.ts` criou antes de morrer no `process.exit`. Remoção candidata (requer autorização; entra no plano junto com o Grupo B).

## 15. Situação do painel (web) e do bot Telegram

- **Painel**: 43/43 testes passando; `FeaturesView`/`ResourcesView` agora usam o listing admin (gerencia desabilitadas/arquivadas); contrato público isolado no backend (testes 8/8). Nenhum objeto novo criado nos testes.
- **Bot Telegram**: `bot.test.ts` passando dentro da suíte completa (296/296); comportamento inalterado nesta missão.

## 16. Pendências externas (dependem de autorização do proprietário)

1. **Executar a limpeza real** do banco (421 IDs + arquivo órfão `0eb50c9c…`) com o script destravado da seção 13 — **não executada nesta missão**.
2. Deploy no Render (não feito; conexão de produção intacta).
3. Rebuild do IPA e homologação física (fora do alcance).
4. Backfill (se aplicável) — não executado.
5. Commit/push das alterações (REGRA ZERO: nada foi commitado).

## 17. Riscos conhecidos e rollback

- **Riscos:**
  - rodar suítes sem `--runInBand` volta a causar corrida no `zrok_test` (mitigado no `npm test`; quem chamar `jest` direto deve passar `--runInBand`);
  - o guard do `setup.ts` faz qualquer suíte apontada para banco sem "test" falhar de propósito (comportamento desejado);
  - a limpeza real, quando autorizada, deve ser executada com o backup da seção 2 presente.
- **Rollback:**
  - código: restaurar arquivos do tar `/home/guest/backups_missao_28/backup_missao_28_estado_atual_20261220.tar.gz` (SHA na seção 2);
  - dados: restaurar `db_dump_missao_28.json` (SHA na seção 2) ou recriar `zrok_test` do zero com as migrations (banco descartável);
  - nenhum backup anterior (Missões 21–27) foi tocado.

## 18. Veredito técnico final

**Missão 28 concluída com sucesso no escopo autorizado.** As causas-raiz dos resíduos foram eliminadas no código (cleanup confiável do teste, `finally` executável nos scripts, guard de isolamento de banco), o `GET /bootstrap` não apresenta mais falsa disponibilidade (integridade verificada por arquivo+SHA reutilizando a regra do catálogo publicado), os testes rodam contra um banco dedicado com 296/296 + 43/43 testes verdes, estáveis em execuções repetidas e resilientes a falhas intermediárias. O plano de limpeza dos 421 IDs está completo, validado em ambiente isolado (dry-run + apply + idempotência + proteção de preservados) e **aguarda apenas autorização para ser executado no banco real** — o qual permaneceu intocado (106/107/106/106, diff zero contra o backup).

---

### Tabela final

| Item | Status |
|---|---|
| Backup + SHA-256 | ✅ criado e verificado |
| Origem dos resíduos (Missão 27) | ✅ confirmada e corrigida no código |
| Isolamento dos testes (`zrok_test` + guard) | ✅ concluído |
| Cleanup do `live_integration_flow.test.ts` | ✅ rastreio + ordem + reporte |
| Scripts `run_live_integration`/`run_http_audit` | ✅ `finally` sempre executa |
| Correção do `/bootstrap` (integridade) | ✅ + 8 testes novos |
| Painel web em listing admin | ✅ + 43 testes verdes |
| Testes backend | ✅ 296/296 (`--runInBand`) |
| Estabilidade (5 execuções) | ✅ contagens estáveis |
| Falha proposital → cleanup | ✅ zero resíduos |
| Supabase bucket | ✅ 0 objetos |
| Banco de produção | ✅ inalterado (diff 0) |
| Plano de limpeza (421 IDs) | ⏸️ pronto, **não executado** (aguarda autorização) |
| Commit / push / deploy | ⏸️ não realizados (REGRA ZERO) |
