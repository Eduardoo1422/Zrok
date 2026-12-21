# RELATÓRIO — MISSÃO 21: Migração definitiva para patches dinâmicos

**Data:** 19/12/2026
**Branch:** `build/missao-19-ipa` (nenhum commit novo — tudo em working tree, conforme restrição)
**Classificação geral:** ✅ **CONCLUÍDA** (com pendências manuais e limitações de ambiente explicitadas nos itens 10 e 11)

---

## 1. Estado Git (inicial e final)

| | Inicial (Etapa 1) | Final (Etapa 10) |
|---|---|---|
| Branch | `build/missao-19-ipa` | `build/missao-19-ipa` |
| HEAD | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` (inalterado) |
| Entradas não commitadas | 14 (4 M + 10 ??) | 42 (mesmas 4 M pré-existentes + alterações da Missão 21 + novos arquivos) |

- **Nenhum commit, push ou deploy foi realizado.** Toda a migração existe apenas no working tree.
- As 4 alterações pré-existentes (`AUDITORIA_IPA_19.md`, `CORRECOES_COMPILACAO_19.md`, `RELATORIO_MISSAO_19.md`, `RESULTADO_BUILD_IOS_19.md`) **não foram tocadas** pela Missão 21.
- O estado pré-missão dos arquivos rastreados é 100% recuperável via `git checkout 8b93c9c -- <arquivo>`.

## 2. Backup (Etapa 1 — com ressalva documentada)

- **Backup original da Etapa 1:** criado e checksumado na Etapa 1 em
  `/tmp/opencode/backup_missao_21/backup_projeto_antes_missao_21.tar.gz`
  — 76.322.987 bytes, SHA-256 `23eec9e942e3324f7e1154490029ad4f60ffff0a39b75c9984bb0ec393465e27`, `chmod 600/700`.
  **Ressalva:** o diretório `/tmp` foi limpo pelo sistema entre a Etapa 1 e a finalização deste relatório —
  o arquivo original não existe mais. Nada foi sobrescrito nem perdido em decorrência: o estado rastreado
  permanece recuperável pelo git (item 1) e os arquivos `.3105` removidos têm fonte de recuperação no item 3.
- **Backup de segurança (criado na Etapa 10, fora do `/tmp`, para não repetir o problema):**
  `/home/guest/backups_missao_21/backup_missao_21_estado_atual_20261219.tar.gz`
  — 75.811.994 bytes, SHA-256 `8839fc8538086ef4b46490f6923169d46cbfa892b88869ecef18aac8fcd91d5f`,
  `chmod 600` (arquivo) / `700` (diretório). Conteúdo: projeto completo sem `node_modules` (inclui `.git`).
- Nenhum backup anterior foi sobrescrito.

## 3. Arquivos `.3105` removidos e preservados (Etapa 1/2)

**Inventário inicial:** 18 arquivos `.3105` em 3 locais (todos com magic `3105PATCH\0` + bplist).

| Local | Qtd | Destino | Justificativa |
|---|---|---|---|
| `ThreeOneOSFive/Resources/` | 6 | **REMOVIDOS** | Eram as entradas de bundle do Xcode (lista hardcoded) — comprovadamente substituídos pelo catálogo dinâmico. Byte-idênticos aos de `Arquivos .3105/` (SHA-256 conferido 1 a 1). |
| `Arquivos .3105/` | 6 | **REMOVIDOS** (diretório removido) | Cópias de trabalho byte-idênticas dos pacotes do bundle — mesmo conteúdo, mesma substituição. |
| `artifacts/missao-16/_extract/Payload/3105.app/` | 6 | **MANTIDOS** | Extração histórica da Missão 16 (evidência de análise de IPA), nunca foi insumo de build e não é dependência do fluxo dinâmico — preservação de rastreabilidade. |

- **Referências removidas no `project.pbxproj`:** 24 linhas (PBXBuildFile, PBXFileReference, grupo `Resources` vazio e itens do build phase) — `grep '\.3105'` no pbxproj agora retorna zero.
- **Fonte de recuperação dos 6 pacotes originais:** `artifacts/missao-16/_extract/` (ou o backup do item 2).
  Pendência de re-upload via painel no item 10.
- **Nenhum componente do formato `.3105` foi apagado:** codec (`PatchPackageCodec`), validação de magic
  (`ZrokPatchDownloadManager`), download e aplicação continuam intactos — inclusive no backend
  (`admin.controller.ts` valida magic `3105PATCH\0` + SHA-256 no upload).

## 4. Arquivos modificados/criados pela Missão 21

**Backend (7):**
- `backend/src/services/storage/driver.ts` — **NOVO** (Etapa 6: interface `StorageDriver`, `LocalStorageDriver`, `resolveStorageDriver`, `getStorageDriver` memoizada).
- `backend/src/tests/missao21_dynamic_catalog.test.ts` — **NOVO** (9 testes, item 9).
- `backend/src/config/index.ts` — `STORAGE_DRIVER` (default `local`) + `storageDriver` exportado.
- `backend/src/services/data.service.ts` — `StorageService` vira fachada do driver; `DEFAULT_APP_CONFIG` sem placeholders; novos `getPublishedCatalog()`, `findPublishedElement()`, `reconcileManagedPatchElements()`.
- `backend/src/controllers/admin.controller.ts` — `getPublished` deriva do catálogo real.
- `backend/src/controllers/api.controller.ts` — download gateado: exige elemento publicado e serve a **versão publicada**.
- `backend/src/tests/patch_lifecycle.test.ts` — teste 4/5 ajustados ao novo contrato.

**Web (3):**
- `web/src/components/views/AppEditorView.tsx` — `DEFAULT_PAYLOAD` sem os 3 placeholders (estrutura vazia em caso de falha de API).
- `web/src/test/patches_flows.test.tsx` — **NOVO** (6 testes de fluxo a nível de App, item 9).
- `web/src/test/patches_view.test.tsx` — **NOVO** (8 testes de fluxo a nível de componente com API mockada, item 9).

**iOS (5):**
- `ThreeOneOSFive/Zrok/SwagFunctionsView.swift` — **REMOVIDO** (lista hardcoded de 6 patches + `.3105` no bundle + revert de switch na linha 289).
- `ThreeOneOSFive/Zrok/ActivationView.swift` — 3 abas → 2 abas (Home + Catálogo dinâmico).
- `ThreeOneOSFive/Zrok/SwagBottomNavView.swift` — navegação 2 abas.
- `ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift` — estado vazio/erro próprio quando API indisponível ou catálogo sem patches (nunca simula disponibilidade).
- `ThreeOneOSFive.xcodeproj/project.pbxproj` — itens de bundle `.3105` removidos.

**Infra (1):** `scripts/ios_static_checks_missao21.sh` — **NOVO** (suíte estática iOS, item 9).

## 5. Arquitetura resultante

- **App iOS:** 2 abas — Home + **Catálogo dinâmo** (`ZrokPublishedTabsView` alimentado exclusivamente por `GET /config/published`). Sem lista fixa, sem nomes/caminhos embutidos, sem fallback fixo. API indisponível → banner de erro com "Atualizar"; backend sem patches → estado vazio explícito. A ativação de patches usa o botão "Executar" com **receipts reais**: `isApplied = publishedReceipts[id] != nil` (nunca marcado antes do sucesso); falha → mensagem de erro clara, sem gravação de receipt.
- **Backend:** fonte única = `AppConfig` (draft/published) + `Resource/ResourceVersion` no PostgreSQL + arquivos via `StorageDriver`. O catálogo publicado é **derivado a cada leitura** com verificação de integridade (recurso existe/não arquivado, versão publicada existe, SHA-256 do arquivo confere) — elemento que não passa na verificação é **descartado do catálogo**, nunca apresentado como publicado.
- **Painel web:** `Gestão de HS` (PatchesView) é a **única interface de criação/publicação de patches**; `Catálogo iOS` (AppEditorView) edita apenas layout/banner/theme/dispositivos e o backend **reconcilia** os elementos geridos (não cria/remove/altera; `resourceId` desconhecido → 400; placeholders legados nunca entram no catálogo).
- **Causa raiz dos switches (Etapa 5) — comprovada sem depender de MCM/ContainerStore:** os 6 pacotes do projeto têm `schemaVersion=9` (lido via `plistlib` dos arquivos reais) mas `PatchPackageCodec` aceita `1..3` → `parseEnvelope` lança `unsupportedVersion` (`PatchPackageCodec.swift:382`) → aplicação falha **antes de qualquer container** → o revert para `false` era do `SwagFunctionsView.swift:289` (arquivo removido). Hoje a falha vira erro claro e o patch **não** é marcado. Não se contornou segurança/isolamento algum do iOS.

## 6. Fluxo completo de publicação (Etapa 3 — validado)

Cadastro no painel → upload com validação de magic `3105PATCH\0` + SHA-256 → metadados (versão/categoria/estado) → **publicar** (transacional: elemento entra em draft+published, `publishedVersion` incrementado) → catálogo iOS via `/config/published` → atualizar (nova versão) → despublicar (elemento sai de draft **e** published, arquivos preservados). Nunca se apresenta arquivo publicado sem integridade confirmada (verificação SHA-256 por elemento na leitura do catálogo).

## 7. Contratos (Etapa 4)

`GET /api/v1/config/published` → `{ version: number, publishedAt, config: { tabs: [...] } }` com elementos contendo **apenas dados reais**: `resourceId`, `name`, `description`, `icon`, `type`, `enabled`, `order`, `status`, `version`, `versionId`, `sha256`, `targetBundleId`, `category`. Placeholders `Anti-Ban Protection` / `Instant Patch Loader` / `Cache Cleaner` eliminados do backend **e** do default do editor web; ids legados `elem-1/2/3` são descartados; `toggle`/`action` sem `resourceId` nunca aparecem; tabs vazias são removidas.

**Download (`POST /api/v1/client/resource/:id/download`):**
- Recurso **não publicado** → `404 PATCH_NOT_PUBLISHED` (audit não incrementa);
- Versão publicada inexistente no banco → `404 PATCH_VERSION_NOT_FOUND` (nunca serve outra versão);
- Publicado → serve **exatamente** a versão anunciada no catálogo (SHA-256 confere byte a byte).

## 8. Armazenamento (Etapa 6)

- Abstração `StorageDriver` com driver `local` **byte a byte idêntico** ao comportamento antigo (escrita atômica tmp+rename, mesmas mensagens de erro, chaves UUID anti path-traversal) — zero migração de dados existentes.
- `STORAGE_DRIVER` (env, default `local`); seleção de `s3` produz **erro explícito** (não habilitado — exige `@aws-sdk/client-s3` + credenciais reais, nada inventado); valor desconhecido também erra — **nunca fallback silencioso**.
- **Produção (Render) — configuração manual documentada, sem credenciais inventadas:** o filesystem do Render é efêmero (apaga pacotes a cada deploy). Recomendação: criar um **Persistent Disk**, montá-lo no serviço e apontar `STORAGE_PATH` para o ponto de montagem. Alternativa S3: instalar o SDK, preencher as credenciais reais no painel do Render e setar `STORAGE_DRIVER=s3`. **Publicação em produção NÃO foi habilitada** — enquanto `STORAGE_PATH` apontar para filesystem efêmero, publicar em produção poderia resultar em "publicado sem arquivo".

## 9. Testes (Etapa 8)

| Suíte | Resultado | Comando |
|---|---|---|
| Backend (PostgreSQL local real + HTTP real via supertest) | ✅ **265/265 — 20 suítes, 0 falhas** | `cd backend && npm test` |
| Web (Vitest + Testing Library, App real + fetch mockado) | ✅ **43/43 — 4 arquivos, 0 falhas** (29 prévios + 14 novos em 2 arquivos) | `cd web && npm test` |
| iOS estático (sem Xcode) | ✅ **17/17 PASS** | `bash scripts/ios_static_checks_missao21.sh` |

**Testes novos backend (`missao21_dynamic_catalog.test.ts`, 9):** catálogo antes/depois da publicação com dados reais e sem placeholders; download byte-idêntico ao anunciado; bloqueio `PATCH_NOT_PUBLISHED` (sem audit); bloqueio `PATCH_VERSION_NOT_FOUND`; editor não injeta placeholders; roundtrip do driver + persistência entre instâncias; anti path-traversal; fábrica explícita (`s3`/desconhecido erram). `patch_lifecycle.test.ts` atualizado ao novo contrato (404 antes de publicar; após publicar serve a versão anunciada).

**Testes novos web (14 em 2 arquivos):**
- `patches_flows.test.tsx` (6, nível App + fetch mockado): cadastro + upload (POST `/admin/feature` + FormData com arquivo); metadados (PUT com id permanente); versões (`POST /admin/resource/:id/version`, sem criar resource novo); publicar; despublicar (confirmação + aviso com nova versão); erros (mensagem do backend no toast, upload não dispara, modal permanece aberto).
- `patches_view.test.tsx` (8, nível componente + módulo API mockado): cadastro, upload válido, metadados, publicar (badge após reload com resourceId no catálogo), despublicar (volta para "Não publicado"), versões, erro da API no cadastro (toast `error` + modal aberto) e upload para patch criado sem pacote (cria o recurso).

**Testes iOS:** cobertos apenas por **checagens estáticas** (17 verificações: remoção da lista hardcoded, bundle sem `.3105`, 2 abas, estados vazio/erro, magic+SHA no download, ativação só via receipts, validação de contrato no sync, sem placeholders). Cenários em runtime (catálogo remoto real, download em dispositivo, integridade, arquivo inválido, falha na aplicação, comportamento dos switches) **não executados** — ver item 11.

## 10. Pendências manuais (não executadas por restrição)

1. **Render/Persistent Disk:** montar disco persistente e setar `STORAGE_PATH` (item 8) antes de qualquer publicação em produção.
2. **S3 (opcional):** instalar `@aws-sdk/client-s3`, credenciais reais no Render, `STORAGE_DRIVER=s3`.
3. **Re-upload dos 6 pacotes `.3105`** via painel (foram removidos do projeto; recuperáveis em `artifacts/missao-16/_extract/` ou no backup do item 2) — a produção continua com 0 recursos (diagnóstico da Missão 20.7).
4. **Alinhamento de schema:** os pacotes atuais são `schemaVersion=9` e o codec aceita `1..3` — enquanto não se gerar/reenviar pacotes com schema suportado **ou** estender o codec com validação própria para v9 (com testes), a aplicação no app falhará com erro claro e o patch não será marcado como ativado.
5. **Commits/push/deploy:** proibidos nesta missão — o histórico do git deve ser resolvido pelo processo autorizado.
6. **Restauração/limpeza:** nenhum — nada além dos `.3105` substituídos foi apagado.

## 11. Limitações do ambiente iOS (Etapa 8/9 — sem macOS/Xcode)

- **A compilação iOS NÃO foi executada e NÃO é declarada aprovada.** Não há `swift`/`xcodebuild` neste ambiente Linux.
- Os 17 checks estáticos garantem os invariantes da migração na fonte Swift/pbxproj, mas **não substituem** build + execução em dispositivo.
- Testes de runtime pendentes de um dispositivo real: fetch do catálogo remoto, estado vazio/erro, download+SHA-256, arquivo inválido, falha na aplicação e comportamento final dos switches (a causa raiz do revert está comprovada estaticamente, item 5).
- Nenhum mecanismo de segurança/isolamento do iOS foi contornado; nenhum exploit foi usado ou modificado.

## 12. Classificação final

| Etapa | Item | Classificação |
|---|---|---|
| 1 | Preservação (git/backup/inventário) | **CONCLUÍDA** (backup original perdido com limpeza do `/tmp`, documentado no item 2 + novo backup persistente criado) |
| 2 | Remoção da lista fixa e dos `.3105` do app | **CONCLUÍDA** |
| 3 | Painel como única interface + fluxo completo | **CONCLUÍDA** |
| 4 | Contrato `/config/published` sem placeholders | **CONCLUÍDA** |
| 5 | Download→SHA→aplicação legítima + causa dos switches | **CONCLUÍDA** (causa raiz comprovada; aplicação de pacotes v9 pendente — item 10.4) |
| 6 | Armazenamento persistente/abstraído | **CONCLUÍDA** (driver pronto; habilitação em produção = pendência manual item 10.1/10.2) |
| 7 | Painel restrito + fonte única de verdade | **CONCLUÍDA** (Gestão de HS = fonte única; editor reconciliado; keys só no bot — tela `LicenseKeysView` existe no código mas **não é roteada** em `App.tsx`) |
| 8 | Testes backend/web + suíte iOS estática | **CONCLUÍDA** (265 + 43 + 17, todos verdes; compilação iOS não executada — item 11) |
| 9 | Critérios de conclusão | **CONCLUÍDA** (cumpridos, com pendências do item 10 declaradas) |
| 10 | Este relatório | **CONCLUÍDA** |

**MISSÃO 21 — CONCLUÍDA.** Todas as mudanças estão em working tree (sem commit/push/deploy), produção intocada, e as pendências manuais (itens 10/11) são de responsabilidade do processo autorizado.
