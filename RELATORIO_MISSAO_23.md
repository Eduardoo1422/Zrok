# RELATÓRIO — MISSÃO 23: HOMOLOGAÇÃO iOS, ARMAZENAMENTO PERSISTENTE E PREPARAÇÃO DE PRODUÇÃO

**Data:** 19–20/12/2026
**Branch:** `build/missao-19-ipa` (nenhum commit novo — tudo em working tree, conforme restrição)
**Classificação geral:** ⚠️ **PARCIAL** — todas as etapas executáveis foram concluídas e estão verdes, incluindo a revalidação isolada dos 12 passos (12/12), a regressão completa (278 + 43 + 17 + 32 + tsc 0) e a verificação funcional das garantias de armazenamento (35/35). A **compilação iOS real** e o **IPA novos** continuam bloqueados por restrições da própria missão (proibição de commit/push e ausência de toolchain macOS/runner que acesse o diretório) — limitação investigada exaustivamente na Etapa 3 e documentada no item 4, não é falha técnica. A homologação em aparelho real e o Persistent Disk no Render são pendências de execução manual (itens 12/13).

---

## 1. Estado Git (inicial e final)

| | Inicial (Etapa 1) | Final (Etapa 10) |
|---|---|---|
| Branch | `build/missao-19-ipa` | `build/missao-19-ipa` |
| HEAD | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` (**inalterado**) |
| Entradas não commitadas | 53 (43 M21 + 9 M22 + relatório M22 — conferidas, não presumidas) | **55** (as **mesmas 53 preservadas** + `docs/GUIA_HOMOLOGACAO_RENDER.md` + `docs/ROTEIRO_HOMOLOGACAO_IOS.md`) |
| Commits locais não enviados | 0 | **0** (`git rev-list --count HEAD ^origin/build/missao-19-ipa` = 0) |

- **Nenhum commit, push, tag ou workflow foi criado/disparado.** Último run do GitHub Actions permanece `m19-unsigned-001` (18/12, anterior à missão); o remoto segue em `8b93c9c`.
- **As 53 entradas originais foram preservadas uma a uma** — prova empírica: diff da lista de arquivos do backup do início da missão × estado atual → **0 arquivos perdidos**; 0 revertidos; 0 excluídos.
- Delta de entradas totalmente contabilizado: +2 docs (Etapas 6/8) — um cache Python incidental (`scripts/__pycache__/`) gerado pela suíte do codec na Etapa 9 foi **limpo** (artefato derivado, regenerável; nenhum arquivo original tocou nele).
- **Correções de pré-compilação no `project.pbxproj`** (working tree, sem commit) — ver item 3: `git diff --stat` final = **36 remoções + 1 inserção** (30 da M21 preservadas + 6 da correção desta missão).

## 2. Backup + checksum (Etapa 1)

- **Backup M21 verificado, NÃO substituído:** `/home/guest/backups_missao_21/backup_missao_21_estado_atual_20261219.tar.gz` — 75.811.994 bytes, SHA-256 `8839fc8538086ef4b46490f6923169d46cbfa892b88869ecef18aac8fcd91d5f` (confere com o registrado na M21/M22).
- **Novo backup integral criado sem substituir os anteriores:** `/home/guest/backups_missao_23/backup_missao_23_estado_atual_20261219.tar.gz` — 75.848.826 bytes, SHA-256 **`8153688356f10e9de49bccf031d1146d58d666c3341df953c4dfb8f5fc2f9534`**, `chmod 600` (arquivo) / `700` (diretório), sem `node_modules`/`__pycache__`, inclui `.git`. Diretório novo `backups_missao_23/` (não criou sobre o diretório da M21).
- **Leitura integral obrigatória concluída:** `RELATORIO_MISSAO_22.md` (241 linhas) e `docs/STORAGE_PERSISTENTE_RENDER.md` (119 linhas) — estado real conferido contra o relatório (não presumido): 53 entradas ✓, `.env` mtime 16/12 ✓, 0 `supabase.co` ✓.

## 3. Auditoria pré-compilação iOS (Etapa 2)

**Projeto:** `ThreeOneOSFive.xcodeproj` — 1 target `3105`, configs Debug/Release (target + projeto), scheme **auto-gerado** (sem `xcshareddata`; o workflow detecta automaticamente), sem SPM/Pods/Cartfile, sem entitlements (`CODE_SIGN_ENTITLEMENTS=""`), bridging header presente.

| Item | Valor auditado |
|---|---|
| Deployment target | `IPHONEOS_DEPLOYMENT_TARGET = 16.0` (confere com `MinimumOSVersion` do IPA) |
| Bundle identifier | `com.apple.mobile.MobileHouseArrest` (confere no Info.plist e no IPA) |
| Versões | `MARKETING_VERSION = 2.0`, `CURRENT_PROJECT_VERSION = 8` |
| Assinatura | `CODE_SIGN_STYLE = Automatic`, **sem** `DEVELOPMENT_TEAM`/provisioning — **não alterada** (não havia necessidade) |
| Swift | `SWIFT_VERSION = 5.0`, `OTHER_LDFLAGS = -lz`, bridging header ok |
| Info.plist | íntegro (parse OK): `CFBundleDisplayName`/`ZrokAPIUrl` presente |
| Integração catálogo remoto | `RemoteAppConfigSync` no pbxproj (3 refs) + usado por 4 arquivos Swift |
| Codec/v9 | `PatchPackageCodec.swift`: `supportedSchemaVersions = [1,2,3,9]`, `latestSchemaVersion = 3` (inalterado) |
| `.3105` no bundle | **0** — fase `Resources` só tem `Assets.xcassets` + `Localizable.strings`; 0 `.3105` no diretório do app; 0 refs no pbxproj |

**Referências aos arquivos removidos na M21 — 2 defeitos LATENTES encontrados e corrigidos** (ambos impediriam a compilação — exatamente o que a Etapa 2 pedia para verificar):

1. **Referência morta a `SwagFunctionsView.swift`** (aba hardcoded removida na M21): 3 ocorrências no pbxproj (PBXBuildFile, PBXFileReference, filho de grupo) + 1 entrada na fase `Sources` — o Xcode falharia com *"Build input file cannot be found"*. **Removidas as 4 linhas.** Confirmado: nenhum código Swift referencia a classe (só comentários).
2. **Linhas órfãs da remoção incompleta do grupo `Resources` na M21:** o diff da M21 apagou `{`, `isa`, `children` e `path` do grupo mas deixou `sourceTree` + `}` sobrando → pbxproj **sintaticamente inválido** (chaves `-1`, profundidade negativa no fim do arquivo — o `}` órfão fechava o objeto raiz prematuramente). **Removidas as 2 linhas.**

**Validação estrutural final do pbxproj (parser próprio + checagens):** chaves 218/218 balanceadas, parênteses balanceados, profundidade mínima 0, 9 seções `Begin/End` completas, **104 fileRefs todos resolvem para arquivos existentes** (0 mortas), **84 entradas `Sources` todas válidas**, `Resources` = 2 (sem `.3105`), nenhum ID citado sem definição (os únicos "extras" são `knownRegions` = `en/vi/zh-Hans/Base`, falso positivo do regex). Regressão imediata: suíte estática iOS **17/17** após as correções.

## 4. Compilação real (Etapa 3) — INVESTIGADA E INTERROMPIDA (limitação exata)

**Nenhuma via de compilação sem push existe neste ambiente.** Investigações realizadas:

| Via investigada | Resultado |
|---|---|
| Xcode/Swift local | **Ausente** — Linux (`xcodebuild`/`swift`/`swiftc`/`xcrun` não existem em lugar algum do sistema; verificado `find /`) |
| Runner macOS com acesso ao diretório | **Não existe** — apenas runners GitHub-hosted; `gh api .../actions/runners` → **0 self-hosted**; única conta/repo: `Eduardoo1422/3105` |
| Alternativa sem push no workflow | **Não há** — `ios-build.yml` só compila refs do origin: `workflow_dispatch` com `snapshot_ref` faz `git fetch origin "+$SNAPSHOT_REF:refs/heads/snapshot"` (linha 86); sem `snapshot_ref` compila o ref remoto = `8b93c9c` = estado **M19.3**, **sem** nenhuma das mudanças M20–M23 (todo o trabalho está em working tree) — build de código obsoleto não valida o estado atual e foi descartado como evidência |
| Inputs de patch/tarball no workflow | **Inexistentes** — os 10 inputs são `build_id, snapshot_ref, ios_path, scheme, use_signing, configuration, flutter_version, jdk_version, profile, build_number` (nenhum leva código de fora do git) |
| SSH para Mac remoto | **Sem host documentado** — `~/.ssh` só tem chave/genérica sem `config`; `known_hosts` com hosts hash; nenhum doc/relatório menciona máquina acessível; nenhum serviço de build (Bitrise/Codemagic/etc.) configurado |
| Outro CI no repo | **Nenhum** — só `ios-build.yml` (+ `ios-share.yml`, que **nem está na default branch**) |
| Cópia isolada compilável | **Inviable sem macOS** — cópia local não tem toolchain; cópia pushada seria "enviando alterações" (proibido) |

**Conclusão (conforme a missão: "se impossível → documentar limitação exata e interromper"):** a compilação foi **interrompida antes de qualquer commit/push**. O precedente M19 (commit `93c4e66` + push para disparar o build) **não foi repetido** — era exatamente o que a missão proíbe resolver automaticamente. **Compilação NÃO aprovada** (e não declarada por verificações estáticas). Pendência com duas saídas, ambas exigindo autorização do processo: (a) push de snapshot + `workflow_dispatch`, (b) execução em máquina macOS com Xcode.

## 5. IPA (Etapa 4)

**Nenhum IPA novo foi produzido** (consequência direta da Etapa 3 — sem compilação não há artefato; nada foi distribuído/publicado).

**Auditoria do IPA de referência** `artifacts/missao-16/missao16-main-afdbb71.ipa` (4.404.948 B, build M16, extraído para auditoria local em `/tmp`):

| Critério | Resultado |
|---|---|
| Estrutura | Padrão: `Payload/3105.app/` + `Info.plist` + `PkgInfo` ✓ |
| Executável | `Mach-O 64-bit arm64` (bin principal 72 KB + `3105.debug.dylib` 16,5 MB — config Debug) ✓ |
| Bundle id / versões | `com.apple.mobile.MobileHouseArrest`, `2.0` (build 8), `MinimumOSVersion 16.0` — **confere com o pbxproj atual** ✓ |
| Entitlements/assinatura | **Sem** `_CodeSignature` e sem `embedded.mobileprovision` — build unsigned (`use_signing=false`), como registrado na M19 ✓ |
| `.3105` antigos | **6 presentes** (`HS ALTO/BARRIGA/PEITO/PESCOÇO/PESCOÇO-ANTENA/SACI`) — é o estado **pré-M21**; o estado atual compila com **0** (conferido na Etapa 2) |
| Componentes do catálogo remoto | **Presentes** no dylib (560 matches de `RemoteAppConfigSync|schemaVersion|3105PATCH`; magic `3105PATCH/v` localizado) ✓ |
| Config de API | `ZrokAPIUrl = https://zrok-api.onrender.com/api/v1` no Info.plist — ambiente Render esperado ✓ |

## 6. Armazenamento — verificação local (Etapa 5)

Código conferido linha a linha (`backend/src/services/storage/driver.ts`, `config/index.ts`, `app.ts`) + **verificação funcional executada** (script controlado, 3 modos, **35/35 verificações PASS**, nada de produção):

| Garantia obrigatória | Verificação | Resultado |
|---|---|---|
| Efêmero nunca tratado como persistente | `STORAGE_PATH=/tmp/...` → aviso `EFÊMERO` explícito (não silencioso, não finge) | ✅ 13/13 no modo local-efêmero |
| Driver inválido → erro explícito | `s3` → *"não está habilitado"*; desconhecido → *"desconhecido (valores aceitos: local)"* | ✅ |
| Sem fallback silencioso | `verifyStorageReady()` com `s3` → **FATAL no boot**; `getStorageDriver(s3)` lança (não cacheia fallback) | ✅ 9/9 no modo s3 |
| Init identifica a situação | log `driver=local basePath=... status=ok (sonda write/read/sha/remove)` + aviso efêmero ou `FATAL` + `exit(1)` | ✅ |
| Upload/download sem divergência | roundtrip save→SHA→read→exists→remove byte-idêntico; driver memoizado (mesmo storage nos dois sentidos) | ✅ 13/13 no modo local-persistente |
| Path traversal | `../../etc/passwd`, `/etc/shadow`, `a/b`, `..`, `""` → todos recusados | ✅ |

`verifyStorageReady()` é chamado por `startServer()` **antes** do `listen`; `.env` intocado (mtime 16/12, 0 `supabase.co`, sem `STORAGE_*` — usa padrão `./uploads`); produção não foi tocada.

## 7. Solução escolhida para o Render (Etapa 5)

**Comparação obrigatória** (detalhada em `docs/STORAGE_PERSISTENTE_RENDER.md` §3, revalidada):

| Critério | Persistent Disk | S3 |
|---|---|---|
| Custo | Fixo mensal por tamanho + tráfego | Variável (armazenamento+requisições+transferência) |
| Simplicidade | **Máxima** — monta disco, aponta `STORAGE_PATH`, zero código | SDK `@aws-sdk/client-s3` + driver novo + credenciais |
| Persistência em deploy | **Não perde** (disco separado do deploy) | Não perde |
| Compatibilidade com driver atual | **Total** (o `local` já é byte a byte) | **Nenhuma hoje** (`s3` lança erro explícito até ser implementado) |
| Risco | Baixo (sem credenciais novas) | Médio (chaves AWS: rotação/vazamento/custo) |

**Decisão: Render Persistent Disk + `STORAGE_DRIVER=local`** — única opção que resolve a perda de arquivos em deploys **sem alterar código nem inventar credenciais**, preservando a abstração `StorageDriver`. S3 permanece como opção futura com credenciais reais fornecidas pelo operador. **Nada foi aplicado em produção** (a configuração é manual e autorizada — item 12).

## 8. Guia criado (Etapa 6)

**`docs/GUIA_HOMOLOGACAO_RENDER.md`** — procedimento operacional manual com os **10 itens exigidos**: (1) identificar o serviço, (2) configurar o disco, (3) caminho/mount path, (4) variáveis (`STORAGE_DRIVER`/`STORAGE_PATH` — só valores comprovados no código), (5) permissões, (6) validação do init com os logs exatos do código, (7) persistência pós-reinicialização (upload→restart→deploy→download com SHA), (8) mesmo storage em upload/download, (9) recuperação de arquivos, (10) identificação de erros nos logs (tabela de padrões literais do código). Fechado com **checklist de aceite**. Sem acesso/alteração de produção; nenhum valor inventado (exemplos marcados como exemplo; credenciais inexistentes por construção).

## 9. Testes isolados dos 12 passos (Etapa 7)

**`missao22_publication_flow.test.ts` — 12/12 PASS** (ambiente isolado, PostgreSQL local):

| # | Passo | Resultado |
|---|---|---|
| 1 | Cadastro (recurso via API admin, categoria+feature próprios) | ✅ |
| 2 | Fixture `.3105` gerada pelo codec de referência (schemaVersion 9, sem patches de jogos) | ✅ |
| 3 | Upload multipart `POST /admin/resource` | ✅ |
| 4 | Magic `3105PATCH\0` conferido no storage + rejeição de inválido | ✅ |
| 5 | SHA-256 registrado no banco confere com os bytes enviados | ✅ |
| 6 | Versão 1.0.0 registrada | ✅ |
| 7 | Publicação `POST /admin/patch/:id/publish` | ✅ |
| 8 | Catálogo `/config/published` anuncia versão + SHA-256 | ✅ |
| 9 | Download `POST /client/resource/:id/download` devolve o pacote | ✅ |
| 10 | **SHA-256 do download == anunciado no catálogo == banco** (entrega exata da versão anunciada) | ✅ |
| 11 | Despublicação remove o elemento do catálogo | ✅ |
| 12 | Download após despublicar → `404 PATCH_NOT_PUBLISHED` | ✅ |

**Isolamento comprovado:** `beforeAll` recusa `DATABASE_URL` com `supabase.co` (asserção); fixture gerada localmente via `scripts/codec3105.py`; 0 contatos com produção.

## 10. Roteiro iOS criado (Etapa 8)

**`docs/ROTEIRO_HOMOLOGACAO_IOS.md`** — 4 áreas com passos, resultado esperado e critério de reprovação: **Catálogo** (A1 abre, A2 carrega, A3 vazio, A4 falha de conexão com preservação do cache, A5 atualização de versão), **Download** (B1 publicado, B2 falha de rede, B3 SHA-256 com descarte em divergência, B4 pacote inválido, B5 versão indisponível), **Aplicação** (C1 só após validação, C2 estado só após sucesso/receipt, C3 falha não produz falso estado, C4 restauração após reiniciar, C5 reversão na despublicação), **Logs** (o que coletar: mensagens `ZrokApp:`/`Error loading data:`/status de download/erros de contrato `[storage]`; o que **nunca** coletar: licenças, `ZrokLicenseId`, `ZrokUsernameToken`, Keychain, `Authorization`, `DATABASE_URL`, binários `.3105`). Fatos do app tirados do código (endpoint `GET /config/published`, `ZrokAPIUrl`, fluxo `downloadAndApplyPatch` com magic+SHA+receipt, persistência em `UserDefaults`). **Declaração explícita: o roteiro NÃO foi executado em aparelho físico** — sem data de execução, não se declara homologação em dispositivo real.

## 11. Regressão completa (Etapa 9)

| Suíte | Resultado | Comando |
|---|---|---|
| Backend (PostgreSQL local + HTTP real) | ✅ **278/278 — 21 suítes** | `cd backend && npm test` |
| Tipagem backend | ✅ **0 erros** | `npx tsc --noEmit` |
| Web (Vitest + Testing Library) | ✅ **43/43 — 4 arquivos** | `cd web && npm test` |
| iOS estático (pós-correção do pbxproj) | ✅ **17/17 PASS** | `bash scripts/ios_static_checks_missao22.sh` |
| Codec `.3105` (6 pacotes reais) | ✅ **32/32 OK** | `python3 scripts/test_codec3105.py` |
| Fluxo controlado 12 passos | ✅ **12/12** | `npx jest missao22_publication_flow` |
| Garantias de storage (script M23) | ✅ **35/35** | 3 modos (local-efêmero/local-persistente/s3) |

**Funcionalidades confirmadas válidas** (cobertas pelas 21 suítes backend): licenças, bot Telegram, inline keyboards, controle administrativo, catálogo dinâmico, versionamento, SHA-256, download das versões publicadas, armazenamento (driver/sonda/erros), path traversal. **Nenhum teste removido, nenhum reduzido.** Cobertura: 278 (M22) → **278** (inalterada) + validações novas executadas fora do repositório (script da Etapa 5 em `/tmp`).

## 12. Pendências (declaradas, não executadas por restrição)

1. **Compilação iOS real + IPA** — exige (a) push de snapshot autorizado + `workflow_dispatch`, ou (b) máquina macOS com Xcode (item 4). Sem isso, `docs/ROTEIRO_HOMOLOGACAO_IOS.md` não pode ser executado.
2. **Persistent Disk no Render** — configuração manual do operador seguindo `docs/GUIA_HOMOLOGACAO_RENDER.md` (disco + `STORAGE_PATH` + restart + verificação pós-deploy). Produção intocada nesta missão.
3. **Re-upload dos 6 pacotes `.3105`** via painel + republicação (produção com 0 recursos; fonte: `artifacts/missao-16/_extract/`).
4. **Homologação em aparelho real** — executar fisicamente o roteiro da Etapa 8 e preencher a declaração de execução.
5. **v9 protegido por senha** continua sem exemplo real (0/6 pacotes históricos protegidos).
6. **Histórico git** (commits/push) — processo autorizado (M19 tinha precedente de commit+push; aqui proibido).

## 13. Riscos

| Risco | Severidade | Mitigação/status |
|---|---|---|
| Estado atual **nunca compilou** (só estáticos + histórico M19) | Alto para release | Pendência 1; os 2 defeitos de pbxproj que impediriam o build foram corrigidos e validados (item 3) |
| Produção com `STORAGE_PATH` efêmero → perda de pacotes a cada deploy | Alto | Código já avisa/FALHA no boot; guia de configuração pronto (item 8); aplicação = pendência 2 |
| Build em ref obsoleto (`8b93c9c`) seria enganoso como evidência | Médio | Descartado na Etapa 3; documentado |
| Referências mortas no pbxproj poderiam re-reaparecer em edições futuras | Baixo | Suíte estática iOS (17 checks) roda em toda regressão e falharia |
| Cache `__pycache__`/fixtures sujando o working tree | Baixo | Delta auditado e limpo (item 1); artefatos derivados |

## 14. Evidências

- **Git:** `git status --porcelain` (55), `git rev-list --count HEAD ^origin/...` (0), `git diff --stat project.pbxproj` (36+/1−), `gh run list` (último run 18/12).
- **Backups:** SHA-256 M21 `8839fc85…` (verificado) e M23 `81536883…` (criado).
- **Diff de arquivos backup×atual:** 3 novos (2 docs + 1 cache limpo), **0 perdidos**.
- **pbxproj:** validação estrutural (218/218 chaves, 104 refs, 84 Sources, Resources=2, 0 `.3105`, 0 mortas).
- **IPA:** extração em `/tmp/opencode/ipa_audit/` (Info.plist parseado, `file` no Mach-O, `strings` no dylib, contagem de `.3105`).
- **Storage:** script `/tmp/opencode/verify_storage_m23.ts` — 35/35 em 3 modos.
- **Testes:** saídas de `npm test` (278), `tsc` (0), web (43), iOS (17), codec (32), jest 12 passos (12).
- **Documentos criados:** `docs/GUIA_HOMOLOGACAO_RENDER.md`, `docs/ROTEIRO_HOMOLOGACAO_IOS.md` (varredura de padrões de credencial: 0 ocorrências; só URL pública já presente no Info.plist).
- **Produção:** `.env` mtime 16/12 intacto; 0 `supabase.co`; nenhum deploy/disparo.

## 15. Classificação final

| Etapa | Item | Classificação |
|---|---|---|
| 1 | Preservação (git/backup/leituras) | **CONCLUÍDA** (53→55 entradas contabilizadas; novo backup sem substituir; M22+storage doc lidos integralmente) |
| 2 | Auditoria pré-compilação | **CONCLUÍDA** (2 defeitos latentes encontrados e corrigidos; validação estrutural 104/84/2 limpa) |
| 3 | Compilação real | **INTERROMPIDA — limitação exata documentada** (sem toolchain/runner/via sem push; sem commit/push tentados) |
| 4 | IPA | **PARCIAL** (nenhum novo — consequência da Etapa 3; IPA de referência auditado em todos os critérios) |
| 5 | Armazenamento | **CONCLUÍDA** (código + 35/35 garantias; comparação revalidada) |
| 6 | Guia Render | **CONCLUÍDA** (10 itens + checklist, sem inventar valores) |
| 7 | Testes isolados 12 passos | **CONCLUÍDA** (12/12, isolamento comprovado, entrega exata da versão anunciada) |
| 8 | Roteiro iOS | **CONCLUÍDA** (4 áreas; execução física pendente declarada) |
| 9 | Regressão | **CONCLUÍDA** (278 + 0 tsc + 43 + 17 + 32 + 12, todos verdes) |
| 10 | Auditoria final | **CONCLUÍDA** (0 commits/push/deploy, 0 produção, 0 credenciais, 0 arquivos perdidos) |
| 11 | Este relatório | **CONCLUÍDA** |

**MISSÃO 23 — PARCIAL.** Todos os itens executáveis neste ambiente foram concluídos e verdes, com dois defeitos reais de pré-compilação corrigidos e documentação operacional entregue (guia Render + roteiro iOS). As validações essenciais restantes — **compilação iOS real + IPA novos**, **Persistent Disk em produção** e **homologação em aparelho físico** — são pendências de infra/configuração manual/aparelho com execução bloqueada por restrição da missão (não por falha técnica), detalhadas no item 12. Não houve regressão, perda de trabalho, commit/push/deploy ou alteração de produção — os critérios de REPROVADA não se aplicam.
