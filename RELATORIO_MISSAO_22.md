# RELATÓRIO — MISSÃO 22: Fechamento das pendências e validação real dos patches dinâmicos

**Data:** 19/12/2026
**Branch:** `build/missao-19-ipa` (nenhum commit novo — tudo em working tree, conforme restrição)
**Classificação geral:** ⚠️ **PARCIAL** — todas as validações executáveis foram concluídas e estão verdes; as duas validações essenciais restantes (**compilação iOS real** e **armazenamento persistente em produção**) são bloqueadas por restrições da própria missão (proibição de commit/push e de alterar produção sem autorização) e estão documentadas como pendência, não como falha. Itens 12/13 detalham.

---

## 1. Estado Git (inicial e final)

| | Inicial (Etapa 1) | Final (Etapa 10) |
|---|---|---|
| Branch | `build/missao-19-ipa` | `build/missao-19-ipa` |
| HEAD | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` | `8b93c9c014c93a0391d3d1e7d756e9a802905e38` (**inalterado**) |
| Entradas não commitadas | 43 (as da Missão 21) | 53 (**as mesmas 43 da M21 preservadas** + 9 da M22 + este relatório) |
| Commits locais não enviados | 0 | **0** (`git rev-list --count HEAD ^origin/build/missao-19-ipa` = 0) |

- **Nenhum commit, push, tag ou deploy foi criado/enviado.** O remoto `origin/build/missao-19-ipa` também permanece em `8b93c9c` (nenhum workflow disparado — último run é `m19-unsigned-001` de 18/12, anterior a esta missão).
- **As 43 entradas da Missão 21 não foram descartadas nem revertidas** (verificadas uma a uma no `git status --porcelain`: 4 M pré-existentes intocadas, deleções dos `.3105`, alterações M21 e arquivos novos da M21 continuam presentes).
- **Alterações da Missão 22 (9 entradas):**

| Tipo | Arquivo |
|---|---|
| M | `ThreeOneOSFive/helpers/PatchPackageCodec.swift` (suporte v9 — item 4) |
| M | `backend/src/app.ts` (sonda de prontidão do storage no boot — item 8) |
| M | `backend/src/tests/patch_package_codec.test.ts` (fixture real + política de versões + teste 10) |
| ?? | `backend/src/tests/missao22_publication_flow.test.ts` (12 passos — item 9) |
| ?? | `backend/src/tests/fixtures/missao22/controlled_v9.3105` (fixture gerada) |
| ?? | `scripts/codec3105.py` (harness de referência executável) |
| ?? | `scripts/test_codec3105.py` (suíte de 32 testes) |
| ?? | `scripts/ios_static_checks_missao22.sh` (checagens estáticas M22) |
| ?? | `docs/STORAGE_PERSISTENTE_RENDER.md` (item 8) |
| M | `backend/src/services/storage/driver.ts` (dentro do diretório novo `backend/src/services/storage/` — `verifyStorageReady`) |

- `.env` **intocado** (mtime 16/12, anterior à missão); nenhuma credencial foi lida, impressa ou alterada. Licenças/chaves não foram modificadas.
- Estado rastreado 100% recuperável via `git checkout 8b93c9c -- <arquivo>`.

## 2. Backup + checksum (Etapa 1)

- **Verificado, NÃO substituído, NÃO recriado** (estava íntegro — nenhum novo backup foi necessário):
  `/home/guest/backups_missao_21/backup_missao_21_estado_atual_20261219.tar.gz`
  — 75.811.994 bytes, **SHA-256 `8839fc8538086ef4b46490f6923169d46cbfa892b88869ecef18aac8fcd91d5f`** (confere com o registrado no RELATORIO_MISSAO_21 §2), `chmod 600` (arquivo) / `700` (diretório), sem `node_modules`, inclui `.git`.
- O backup original da M21 em `/tmp` continua perdido com a limpeza do sistema (ressalva já documentada na M21 §2); nada foi sobrescrito nesta missão.
- `RELATORIO_MISSAO_21.md` (150 linhas) **lido integralmente**; estado real dos componentes verificado (não presumido): `SwagFunctionsView.swift` removido ✓, `driver.ts` (6.015 B) ✓, `missao21_dynamic_catalog.test.ts` (16.605 B) ✓, `ios_static_checks_missao21.sh` (4.078 B) ✓.

## 3. Investigação do `schemaVersion` 9 (Etapa 2 — ANTES de alterar o codec)

**3.1 Origem do schema 9 — EXTERNA ao repositório (comprovado):**
- `git log -S"encryptedPayload" --all`, `-S"schemaVersion: 9" --all`, `-G"latestSchemaVersion = [89]" --all` → **nenhum commit** do repositório jamais gerou ou continha o formato v9.
- Histórico do codec neste repo: **v1** (`adc556e` "feat: publish 3105 beta 3 source") → **v2** (`2d1aa3e`) → **v3** (`c8fa27a`/`24ee36b`/HEAD). `latestSchemaVersion = 3` desde então.
- Os 6 pacotes `.3105` entraram **já prontos** no commit `c8fa27a` (10/11/2026, "Finaliza integração dos patches ZROK"). Nenhum gerador (`.py/.js/.sh`) do envelope existe no repo.

**3.2 Documentação/referência disponível no projeto:**
- `RELATORIO_MISSAO_20_6.md:145-153` descreve o formato: magic **exato de 10 bytes `3105PATCH\0`** + envelope *binary plist*, chaves **AES-256-GCM**, **AAD `"3105PATCH/v{v}/payload/{uuid}"`**, PBKDF2-HMAC-SHA256 para pacotes com senha, **`keyFingerprint = SHA256(key)`**, `replacementDigests` re-verificado no decode. **O pacote v9 obedece exatamente essa especificação com `v=9`** — ou seja, v9 não é um formato novo, é o mesmo formato com o número de versão 9.

**3.3 Diferenças estruturais 1/2/3 vs 9 (medidas nos 6 pacotes REAIS, descriptografados offline com AES-256-GCM):**

| Aspecto | Schemas 1–3 (repo) | Schema 9 (históricos) |
|---|---|---|
| Magic + envelope | `3105PATCH\0` + bplist | **idêntico** |
| Campos do envelope | `schemaVersion, packageID, isPasswordProtected, kdfSalt?, kdfIterations?, wrappedContentKey?, publicContentKey?, keyFingerprint, encryptedPayload` | **mesmos campos e mesmos tipos** (os 6: não protegidos → só `publicContentKey`; sem campos KDF) |
| AAD do payload | `3105PATCH/v{schemaVersion}/payload/{uuid}` | **idêntico com v=9** (por isso só abre com AAD v9) |
| Payload | `{project, replacementDigests}` | **idêntico** |
| Projeto | `PatchProject` (CodingKeys explícitas) | mesmos campos **+ extras inerteis**: `settings: []`, `operation: "replace"`, `containerKind: "application"`, `appGroupIdentifiers: []`, `systemAppGroupIdentifiers: []` — **ignorados com segurança** pelo Codable atual |
| Senha | opcional | **0/6 protegidos** (`isPasswordProtected=false`, `isPrivate=false`) |

- **Campos obrigatórios conferidos 1 a 1:** envelope (`packageID` UUID, `keyFingerprint` de 32 B, `encryptedPayload` ≥ 28 B, `publicContentKey` de 32 B quando não protegido / `kdfSalt` 16 B + `kdfIterations` 100k–1M + `wrappedContentKey` quando protegido) e payload (`project.id == packageID`, `name`, `createdAt`/`updatedAt`, `rules[]` com `id/bundleID/relativePath/replacementFilename/replacementData`, `replacementDigests` com exatamente 1 digest SHA-256 por regra).
- **Integridade/autenticação preservadas:** GCM autentica ciphertext+AAD (1 bit alterado → falha), `keyFingerprint == SHA256(contentKey)` conferido antes de abrir, digests por regra conferidos após o decode, `project.id == packageID` conferido. Os 6/6 pacotes reais passam em **todas** as verificações (fp ✓, decrypt ✓, digests ✓) — v9 foi gerado na mesma especificação, **não** presumimos compatibilidade: medimos.

## 4. Compatibilidade implementada (Etapa 2)

**Implementada com base na evidência do item 3** — em `ThreeOneOSFive/helpers/PatchPackageCodec.swift`:

- Novo `static let supportedSchemaVersions: Set<Int> = [1, 2, 3, 9]` com documentação da justificativa de cada versão e da regra "4..8 e 10+ continuam caindo em `unsupportedVersion` — nunca se aceita silenciosamente um formato desconhecido".
- As **4 guardas de faixa** `minimumSchemaVersion...latestSchemaVersion` (encode `:91`, re-encode `:226`, `parseEnvelope` `:398`, checagem de `keyAADVersion` `:408`) trocadas por `.contains(...)` sobre o conjunto explícito — **conjunto fechado, não intervalo**.
- **Erro ESPECÍFICO:** `keyAADVersion` desconhecida agora lança `unsupportedVersion` (antes era engolido como "corrompido" genérico) — no Swift e no harness.
- **Preservado:** `latestSchemaVersion = 3` (o app continua **codificando** só v3 — nada passa a gravar v9); parsers 1..3 intactos (roundtrip por versão); todas as verificações de integridade (magic, GCM, fingerprint, digests, packageID); mensagens/erros anteriores; significado de nenhum campo alterado; `PatchProject`/`PatchRule`/`PatchDirectory` não modificados.
- **Verificação executável (Linux):** `scripts/codec3105.py` (espelho fiel do Swift: envelope, AADs, KDF, validação de projeto idêntica a `PatchPathValidator`) + `scripts/test_codec3105.py` → **32/32 OK**, cobrindo: roundtrip de **cada** versão suportada (1,2,3,9); conjunto explícito; **os 6 pacotes históricos REAIS** (decode + digests + forma do envelope — não são fixtures artificiais); versões desconhecidas 4–8/10 (envelope forjado a partir do pacote real → `UnsupportedVersion`); `keyAADVersion` inválida → `UnsupportedVersion`; malformados (magic, truncamento, plist inválido, payload cortado); campos ausentes (envelope e payload); falhas de integridade (tag GCM, fingerprint, digest adulterado, `packageID` divergente); pacotes protegidos (v3 e **v9 sintético** — roundtrip, senha errada, senha ausente, AAD inválido); validação de projeto (bundle não canônico, `../`, caminho absoluto, alvo duplicado, nome vazio, caracteres de controle).
- `npx tsc --noEmit` limpo; teste backend atualizado (`patch_package_codec.test.ts`: fixture real em `artifacts/` + política `{1,2,3,9}` + teste 10 garantindo que os 6 pacotes reais continuam).

## 5. Componentes iOS modificados (Etapa 3/4)

- **Apenas UM arquivo Swift foi modificado na Missão 22:** `ThreeOneOSFive/helpers/PatchPackageCodec.swift` (item 4).
- **Fluxo download→aplicação rastreado estaticamente, sem alteração** (10 passos comprovados na fonte):
  1. **Catálogo remoto:** `RemoteAppConfigSyncService.swift:123-169` — `GET {base}/config/published`, HTTP/JSON validados, `validateCatalogStructure` rejeita contrato inválido (`lastError` propagado, nunca silêncio).
  2. **Recurso publicado:** o backend só serve com elemento publicado (`PATCH_NOT_PUBLISHED`, `api.controller.ts:152-155`).
  3. **Versão correta:** serve exatamente a versão anunciada (`api.controller.ts:159-164` → `PATCH_VERSION_NOT_FOUND`).
  4. **Download:** `ZrokPatchDownloadManager.swift:67-188` (Keychain obrigatório → `unactivated`; cache só reutiliza bytes já verificados `:79-88`; erros tipados `:137-181`).
  5. **SHA-256:** conferido **antes** de qualquer decode/aplicação (`:239-247` → `integrityCheckFailed`; backend também confere o seu `INTEGRITY_ERROR`).
  6. **Formato:** magic `3105PATCH\0` conferido (`:230-233`).
  7. **Mecanismo legítimo:** gate `KernelExploit.requiresSandboxEscape && !hasSandboxAccess()` **antes** de aplicar (`:256-260`); containers via `ContainerStore.resolveAppContainerPath` (MCM → scan de metadados → `nil` → `targetAppUnavailable` explícito, `ContainerStore.swift:93-126`). **Nenhuma segurança/isolamento do iOS foi contornado.**
  8. **Confirmação:** receipt vem só do `DevicePatchService.apply` real (`:266-280`); falha de aplicação ≠ falha de download (tipos distintos: `applicationError` vs `decodingError` vs `integrityCheckFailed`).
  9. **Persistência:** receipt persistido em `UserDefaults` (`ZrokPublishedProjectID_<resourceId>` em `ZrokPublishedTabsView.swift:660-672`) + journal em disco (`DevicePatchService.latestReceipt`, `:357-371`) — restaurado em `onAppear`/sync.
  10. **UI só após sucesso:** `isApplied = publishedReceipts[id] != nil` (`:502`) — receipt gravado **apenas** no `case .success`; `case .failure` grava só mensagem de erro (`:674-675`); falha de restauração **mantém** o receipt (`:642`) — estado nunca é perdido nem fingido.
- **Falhas de container:** sem contornar segurança — erro explícito `targetAppUnavailable`/`notAvailable` com orientação; patch nunca aparece aplicado antes de aplicado de verdade.

## 6. Compilação iOS (Etapa 4) — INTERROMPIDO antes de commit/push

| Pergunta | Resposta |
|---|---|
| **Compilou?** | **NÃO** — e **não é declarada aprovada** |
| Xcode/xcodebuild/swift no ambiente | **Ausentes** (Linux; `which xcodebuild swift swiftc` → vazio) |
| Infra macOS | `.github/workflows/ios-build.yml` e `ios-share.yml` (runner `macos-latest`) |
| Por que não usou | Ambos exigem **commit+push**: `workflow_dispatch(snapshot_ref)` faz `git fetch --depth=1 origin "+$SNAPSHOT_REF:refs/heads/snapshot"` (`ios-build.yml:86`) ou push de tag `ios-build/*`. Sem `snapshot_ref`, compila o branch **remoto** (= `8b93c9c`, **sem** as mudanças da M22) — não valida o estado atual. Precedente M19: commit `93c4e66` "Missão 19: compilação via GitHub Actions (estado atual do working tree)" + push — **exatamente o que esta missão proíbe** |
| Ação tomada | **INTERROMPER** antes de criar/enviar qualquer commit, conforme a regra da missão. Nenhum workflow foi disparado (último run: 18/12) |
| Scheme / configuração | Alvo `3105` (M19 usou `scheme=3105`, `configuration=Debug`, `use_signing=false`) |
| Deployment target / assinatura | iOS **16.0**; `CODE_SIGN_STYLE = Automatic` (certificados só no CI) |
| Erros/warnings | Não avaliáveis sem build (nenhuma análise estática foi contada como compilação) |
| IPA produzido | **Nenhum nesta missão** |
| IPA contém `.3105` embutido? | IPAs **históricos** verificados contêm os 6 (ex.: `artifacts/missao-16/missao16-main-afdbb71.ipa`, `dist/Zrok-teste-7ea00eec.ipa`) — mas são **anteriores à M21**; após a M21 os `.3105` saíram do bundle de propósito (pbxproj limpo, catálogo dinâmico). A verificação do IPA da M22 fica pendente do build autorizado |

## 7. Testes iOS (Etapa 8)

| Suíte | Resultado |
|---|---|
| `bash scripts/ios_static_checks_missao22.sh` | ✅ **17/17 PASS** (inclui meta-checagem que executa **toda** a suíte M21 → **17/17 PASS** interna) |
| Suíte nova M22: conjunto v9 explícito, zero guardas de faixa restantes, `unsupportedVersion` específico, integridade intacta (fingerprint/digests/AAD/magic), ferramentas + 6 pacotes reais + bundle sem `.3105` | ✅ todas verdes |
| `python3 scripts/test_codec3105.py` | ✅ **32/32 OK** (inclui os **6 pacotes históricos reais**) |
| Testes de runtime Swift (XCTest) | **Não existem** — o projeto tem alvo único `3105`, sem target de testes |
| Compilação real | **Não executada** (item 6) |

## 8. Armazenamento (Etapa 5)

**Revisão do driver** (`backend/src/services/storage/driver.ts` + `data.service.ts`): upload (escrita atômica tmp+rename + SHA-256), download (relê e revalida SHA → `STORAGE_ERROR`/`INTEGRITY_ERROR`), remoção idempotente, `validateStorageKey` (UUID, sem separadores) + ancoragem do caminho (anti path-traversal), falhas tipadas — tudo preservado byte a byte.

**Comparação Persistent Disk vs S3 → `docs/STORAGE_PERSISTENTE_RENDER.md` §3** (custo, simplicidade, durabilidade, compatibilidade, backup, risco, perda em updates). **Decisão documentada: Render Persistent Disk** — única opção que resolve a perda de arquivos **sem código novo nem credenciais inventadas**, mantendo o driver `local`. S3 fica documentado como futuro (§6: `@aws-sdk/client-s3` + envs reais do operador).

**Integração local preparada (sem fallback silencioso):**
- **Novo `verifyStorageReady()`** chamado por `startServer()` **antes** do `listen` (`backend/src/app.ts`): resolve o driver (mal configurado/`s3` → **erro explícito + `process.exit(1)`**), garante o diretório, executa **sonda gravar→ler→confere SHA-256→remove**; caminho efêmero conhecido (`/tmp`, `/var/tmp`, `/private/tmp`) → **aviso explícito** (nunca fallback).
- `STORAGE_DRIVER=s3` → erro explícito "não está habilitado"; desconhecido → erro "valores aceitos: local" (testado, M21 caso 9).
- Upload e download usam o **mesmo** driver memoizado (impossível gravar num storage e ler em outro); perda em updates evitada (versões só saem por remoção explícita, com rollback em falha de banco).
- Abstração `StorageDriver` preservada (nenhuma chamadora passou a conhecer detalhe do filesystem).

**Produção (Render): NADA foi alterado** (sem autorização, sem deploy). Procedimento manual completo documentado: serviço escolhido (**Persistent Disk**), variáveis (`STORAGE_DRIVER=local`, `STORAGE_PATH=/data/uploads`), caminho persistente, config passo a passo (§4), **verificação de persistência pós-reinicialização em 5 passos** (log `[storage] driver=local basePath=... status=ok`, download com SHA igual, `ls` no disco, repetir após novo deploy) e **migração de arquivos** (§5). Nenhuma credencial inventada.

## 9. Testes de publicação/download em ambiente isolado (Etapa 6)

**`backend/src/tests/missao22_publication_flow.test.ts` — ✅ 12/12 PASS** (testes de integração REAIS: app Express + PostgreSQL local + filesystem + HTTP supertest; não mocks).

- **Isolamento comprovado:** `DATABASE_URL` = `localhost:5432` (0 ocorrências de `supabase.co` — o `beforeAll` **recusa** rodar contra produção), categoria/licença/feature/recurso próprios removidos no `afterAll`, nenhum elemento de catálogo alheio tocado, **nenhum patch de jogo** executado/modificado/publicado (fixture gerada por `codec3105.py` aponta para `com.example.target`).
- **Os 12 passos, todos verdes:**

| # | Passo | Resultado |
|---|---|---|
| 1 | recurso teste criado via API admin | ✅ (catálogo ainda sem o elemento) |
| 2 | arquivo `.3105` válido (gerado pelo codec, **schemaVersion 9**, magic+bplist, envelope validado e **decodificado** via harness) | ✅ |
| 3 | upload `POST /admin/resource` (multipart) | ✅ (arquivo no storage) |
| 4 | magic `3105PATCH\0` conferido + upload sem magic → **400 explícito**, nada gravado | ✅ |
| 5 | SHA-256 registrado = SHA dos bytes enviados = SHA do arquivo no disco | ✅ |
| 6 | versão `1.0.0` registrada com storageKey correto | ✅ |
| 7 | publicar `POST /admin/patch/:id/publish` | ✅ (`published=true`, versão/SHA corretos) |
| 8 | catálogo `GET /config/published` contém elemento com versão+SHA+bundle | ✅ |
| 9 | download `POST /client/resource/:id/download` → pacote byte-idêntico | ✅ |
| 10 | SHA do download = SHA publicado = SHA do banco | ✅ |
| 11 | despublicar `POST /admin/patch/:id/unpublish` → elemento sai do catálogo, arquivo preservado | ✅ |
| 12 | download após despublicar → **404 `PATCH_NOT_PUBLISHED`**, arquivo segue íntegro | ✅ |

## 10. Testes backend/web (Etapa 8)

| Suíte | Resultado | Comando |
|---|---|---|
| **Backend** (PostgreSQL local real + HTTP real) | ✅ **278/278 — 21 suítes, 0 falhas** (265 da M21 + 12 do fluxo controlado + 1 da política de versões) | `cd backend && npm test` |
| Type-check backend | ✅ **0 erros** | `npx tsc --noEmit` |
| **Web** (Vitest + Testing Library) | ✅ **43/43 — 4 arquivos, 0 falhas** (inalterado da M21: nenhuma regressão) | `cd web && npm test` |
| Codec (harness Python, pacotes reais) | ✅ **32/32** | `python3 scripts/test_codec3105.py` |
| iOS estático | ✅ **17/17** (+17 internas da M21) | `bash scripts/ios_static_checks_missao22.sh` |

- Cobertura web mantida (upload, cadastro, metadados, versionamento, publicação, despublicação, erros, fonte única) — nenhum teste reduzido ou removido; nenhum teste pulado.
- Suítes backend cobrem codec, catálogo, publicação, despublicação, download, integridade, armazenamento, persistência do driver, erros e path traversal (entre as 21).

## 11. Auditoria de regressão de segurança (Etapa 9)

| Área | Verificação | Status |
|---|---|---|
| Autenticação | `middleware/auth.ts`, `middleware/admin.ts` **não modificados** (ausentes do `git status`) | ✅ intacto |
| Validação de licenças | `services/license.service.ts` intocado; `license.test.ts` verde dentro dos 278; `key_contract.test.ts` verde | ✅ intacto |
| Limites de dispositivos | fluxo `DEVICE_LIMIT_REACHED` (iOS + backend) intocado; testes verdes | ✅ intacto |
| Auditoria (auditLog) | gravações inalteradas (cenário A do missao14 continua registrando `RESOURCE_DOWNLOADED`) | ✅ intacto |
| Bot Telegram | `bot/bot.ts` intocado; `bot.test.ts` verde | ✅ intacto |
| Inline keyboards / controle administrativo | rotas e handlers de admin inalterados; rotas de licença continuam **só no bot** | ✅ intacto |
| Licenças/chaves no painel web | `LicenseKeysView.tsx` existe mas **não é roteado** em `App.tsx` (grep negativo); nenhuma rota nova de licença | ✅ intacto |
| Isolamento de dados | suíte M22 cria/remove só os próprios dados; `AppConfig` não restaurado por snapshot; nenhum elemento alheio tocado | ✅ |
| Validação de arquivos | magic no upload (400), SHA-256 no download (`INTEGRITY_ERROR`), recusa de arquivo ausente (`STORAGE_ERROR`) — testes verdes | ✅ intacto |
| Proteção de armazenamento | `validateStorageKey` + ancoragem de caminho + testes anti path-traversal verdes; nova sonda de boot **reforça** | ✅ reforçado |
| Placeholders | Anti-Ban / Instant Patch Loader / Cache Cleaner aparecem **apenas em comentários** explicativos (nenhum elemento real em backend/web/Swift) | ✅ |
| Fonte única (Gestão de HS) | `reconcileManagedPatchElements` no `saveDraft` intacto (`data.service.ts:626,740`); editor não sobrescreve recursos gerenciados | ✅ intacto |
| Segurança iOS | nenhum exploit/kernel/sandbox modificado ou contornado; nenhuma checagem de integridade removida do codec | ✅ |
| `.env` / credenciais / licenças | intocados (mtime 16/12); nada impresso | ✅ |
| Produção (Render/Supabase) | nenhum deploy, alteração ou escrita | ✅ intocada |
| Git | 0 commits, 0 pushes, 0 tags, 0 workflows disparados | ✅ |

**Nenhuma funcionalidade de licenças foi modificada; nenhuma regressão de segurança detectada.**

## 12. Pendências manuais (não executadas por restrição)

1. **Compilação iOS real** — exige commit+push autorizado (snapshot no origin) ou runner macOS local. Enquanto isso, o suporte a v9 está validado por harness espelho + checagens estáticas, **não** por build (item 6).
2. **Render Persistent Disk + `STORAGE_PATH`** — procedimento completo em `docs/STORAGE_PERSISTENTE_RENDER.md` §4/§5; exige autorização do operador (item 8).
3. **Re-upload dos 6 pacotes `.3105` via painel + republicação** — pendência da M21 (§10.3), produção continua com 0 recursos (fonte: `artifacts/missao-16/_extract/`).
4. **Deploy do backend** com as mudanças da M22 (working tree) — processo autorizado.
5. **Teste em dispositivo real** dos 10 passos do fluxo iOS (fetch, download, SHA, aplicação, persistência, UI) — sem dispositivo/macOS aqui.
6. **Pacote v9 protegido por senha**: nenhum dos 6 reais é protegido — o caminho KDF+v9 foi coberto apenas por fixture sintético; validar com exemplo real quando existir.
7. **Commits/push/histórico git**: processo autorizado (proibido aqui).

## 13. Riscos conhecidos

1. **Sem compilação Swift**, um erro de digitação no `PatchPackageCodec.swift` só apareceria no build — mitigado por mudanças mínimas (4 guardas + 1 conjunto + 1 separação de erro), 17 checagens estáticas e o harness espelho; **não é prova de compilação** (item 6).
2. **Harness Python é espelho, não o código Swift** — divergência futura entre eles é possível; os checks estáticos amarram as guardas do Swift, e o cabeçalho de `codec3105.py` declara a limitação.
3. **Versões 4–8 e 10+ continuam rejeitadas** (`unsupportedVersion`) — intencional (nunca aceitar formato não verificado), mas pode recusar pacotes de terceiros ainda não auditados.
4. **v9 protegido por senha sem exemplo real** (item 12.6).
5. **`verifyStorageReady` encerra o boot** se o storage falhar — comportamento novo e intencional (erro explícito em vez de backend "saudável" que falha no primeiro upload); pode surpreender em ambiente read-only.
6. **Produção continua efêmera** enquanto não montar o disco: o aviso de boot alerta, mas não substitui a configuração manual (item 12.2).
7. A fixture da suíte M22 exige `python3` + `cryptography` no ambiente de teste — se ausentes, o teste **falha com mensagem explícita** (nunca pula silenciosamente).

## 14. Evidências

- **Git:** `git status --porcelain` (53 entradas; 43 da M21 preservadas + 9 da M22 + este relatório), `git rev-parse HEAD` = `8b93c9c…`, `git rev-list --count HEAD ^origin/build/missao-19-ipa` = 0, `gh run list` (último run 18/12, nenhum disparado).
- **Backup:** `sha256sum /home/guest/backups_missao_21/*.tar.gz` = `8839fc8538086ef4b46490f6923169d46cbfa892b88869ecef18aac8fcd91d5f` (75.811.994 B).
- **schemaVersion 9:** descriptografia dos **6/6 pacotes reais** (AES-256-GCM + AAD v9 + fingerprint + digests, `plistlib`/`cryptography`), buscas `git log -S/-G` sem resultados, `RELATORIO_MISSAO_20_6.md:145-153` (especificação), diff do codec com as 4 guardas substituídas.
- **Testes:** backend `278/278 (21 suítes)`; web `43/43 (4 arquivos)`; `tsc --noEmit` = 0; `python3 scripts/test_codec3105.py` = `32/32 OK`; `bash scripts/ios_static_checks_missao22.sh` = `17 PASS / 0 FAIL` (com suíte M21 interna `17 PASS / 0 FAIL`).
- **Isolamento:** `DATABASE_URL` = `localhost:5432`, 0 `supabase.co` (asserção no teste); `.env` mtime 16/12.
- **Arquivos da missão:** os 9 listados no item 1 (3 modificados + 6 novos), todos em working tree.

---

## Classificação final

| Etapa | Item | Classificação |
|---|---|---|
| 1 | Preservação (git/backup/relatório/componentes) | **CONCLUÍDA** (43 entradas M21 preservadas; backup íntegro verificado; M21 lido integralmente) |
| 2 | Investigação do `schemaVersion` 9 | **CONCLUÍDA** (origem externa comprovada; especificação encontrada; 6 pacotes reais medidos campo a campo) |
| 3 | Compatibilidade v9 implementada com evidência | **CONCLUÍDA** (conjunto explícito {1,2,3,9}; 32/32 com pacotes reais; integridade preservada; v4–8/10+ rejeitados) |
| 4 | Fluxo iOS (10 passos) | **CONCLUÍDA** (rastreio estático completo; sem contornar segurança; UI só grava receipt no sucesso) |
| 5 | Compilação iOS real | **PENDENTE — INTERROMPIDA por regra da missão** (exige commit+push proibido; documentada no item 6) |
| 6 | Armazenamento persistente | **PARCIAL** (código+sonda+documentação PRONTOS; montagem do disco no Render pendente de autorização — itens 8/12.2) |
| 7 | Teste controlado de publicação (12 passos) | **CONCLUÍDA** (12/12 em ambiente isolado) |
| 8 | Revalidação do painel web | **CONCLUÍDA** (43/43; fonte única intacta; sem placeholders; keys só no bot) |
| 9 | Suítes completas | **CONCLUÍDA** (backend 278/278, web 43/43, estático 17/17, codec 32/32, tsc 0) |
| 10 | Auditoria de regressão de segurança | **CONCLUÍDA** (nenhuma área de segurança modificada; nenhuma regressão) |
| 11 | Este relatório | **CONCLUÍDA** |

**MISSÃO 22 — PARCIAL.** A compatibilidade com `schemaVersion 9` está **comprovada e implementada** (com evidência de pacotes reais), o fluxo de publicação/download está **comprovado em ambiente isolado (12/12)**, o armazenamento está **preparado e documentado** com verificação de prontidão no boot, e **todas as suítes estão verdes sem nenhuma regressão de segurança**. As duas validações essenciais que faltam para **CONCLUÍDA** — **compilação iOS real aprovada** e **armazenamento persistente validado em produção** — são bloqueadas por restrições explícitas desta missão (proibição de commit/push e de alterar produção sem autorização), não por falhas técnicas: ambas estão detalhadas com procedimento de execução nos itens 6, 8 e 12 para o processo autorizado. Nenhum commit, push, deploy ou alteração de produção foi realizado.
