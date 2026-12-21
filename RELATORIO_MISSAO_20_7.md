# RELATÓRIO — MISSÃO 20.7: Diagnóstico de publicação e disponibilidade dos patches

**Data:** 19/12/2026 · **Projeto:** `/home/guest/Zrok-primeira-versão/`
**Objetivo:** descobrir por que o app Zrok External exibe os patches (HS ALTO, HS PESCOÇO, …) mas não consegue ativar nenhum.
**Natureza:** exclusivamente diagnóstica — nenhuma escrita em produção, nenhuma publicação, nenhum upload, nenhuma alteração de código/`AppConfig`/licença, nenhum commit.

---

## CLASSIFICAÇÃO GERAL: ❌ **REPROVADO** (estado de publicação/disponibilidade em produção)

**Motivo:** em produção **não existe um único patch publicado** (0 `Feature`, 0 `Resource`, 0 `ResourceVersion`, 0 `Category`) e **nenhum dos patches exibidos no app possui versão ou arquivo associado no backend**. A funcionalidade central — ativar patches — está indisponível para 100% dos patches. O diagnóstico da missão foi **concluído e comprovado** (ver §9); o backend está tecnicamente apto (255/255 testes), mas o fluxo de publicação **nunca foi exercitado em uso real** e a aba do app que exibe os HS_* é **hardcoded, sem qualquer vínculo com o backend**.

> Os itens 1–4 e 6 do §9 são **COMPROVADOS**; o item 7 (mecanismo exato do reset dos interruptores no aparelho) é **PROVÁVEL** com lacunas de log documentadas no §6.

---

## 1. Etapa 1 — Preservação (confirmada)

| Verificação | Evidência |
|---|---|
| Branch / HEAD | `build/missao-19-ipa` @ `8b93c9c` — inalterado |
| Estado Git | 13 entradas (12 pré-existentes + `RELATORIO_MISSAO_20_6.md`) — **inalteradas**; esta missão só acrescenta `RELATORIO_MISSAO_20_7.md` |
| Commits / push | 0 |
| `backend/.env` | intacto (mtime 16/12, só chaves, sem `STORAGE_PATH`) |
| Código, migrations, dependências | intocados; nada instalado |
| Relatórios 20.5 e 20.6 | lidos integralmente (20.5: reconciliação + backup; 20.6: auditoria do painel) |
| Dado-chave do 20.5 | produção já tinha **Feature=0, Resource=0, ResourceVersion=0** em 18/12 — confirmado novamente nesta missão |

---

## 2. Etapa 2 — Inventário dos patches (produção, somente leitura)

Fonte: SELECTs via Prisma Client (`/tmp/opencode/m207/inventario.js`), host Supabase confirmado, credencial nunca impressa.

### 2.1 Contagens gerais de produção

| Tabela | Registros |
|---|---|
| **Feature (patches)** | **0** |
| **Resource (pacotes .3105)** | **0** |
| **ResourceVersion (versões)** | **0** |
| **Category** | **0** |
| AppConfig | 1 (linha `default`) |
| LicenseKey / Device / User / AuditLog / UsernameToken | 6 / 3 / 2 / 18 / 2 |

### 2.2 Os patches conhecidos — todos inexistentes no backend

| Patch | No banco (Feature) | Resource | Versões | Arquivo em storage | SHA-256 | Publicação |
|---|---|---|---|---|---|---|
| HS ALTO | **não existe** | — | — | — | — | não publicado |
| HS PESCOÇO | **não existe** | — | — | — | — | não publicado |
| HS PESCOÇO-ANTENA | **não existe** | — | — | — | — | não publicado |
| HS PEITO | **não existe** | — | — | — | — | não publicado |
| HS BARRIGA | **não existe** | — | — | — | — | não publicado |
| HS SACI | **não existe** | — | — | — | — | não publicado |
| Anti-Ban Protection / Instant Patch Loader / Cache Cleaner (placeholders do catálogo) | não existem | — | — | — | — | presentes só no JSON publicado (§3) |

### 2.3 De onde vêm realmente os patches exibidos no app — **COMPROVADO**

Os 6 patches HS_* são **hardcoded no aplicativo iOS**, sem nenhuma chamada de backend:

- Lista e chaves: `ThreeOneOSFive/Zrok/SwagFunctionsView.swift:5-12` (`@State toggleStates` com defaults `false`) e rows fixas `:113-159` (HS ALTO, HS PESCOÇO, HS PEITO, HS BARRIGA, HS PESCOÇO+ANTENA, HS SACI).
- Arquivos `.3105` **empacotados no app**: `ThreeOneOSFive/Resources/*.3105` — 6 arquivos (47.771–64.600 bytes), **magic bytes `3105PATCH\0` válidos** (verificado byte a byte).
- Eles **estão no bundle do build**: `AUDITORIA_IPA_19.md` — `Payload/3105.app/HS ALTO.3105` … `HS SACI.3105` presentes no artefato da Missão 19.
- A aba inteira não contém `fetch`, `URLSession` nem referência a `/config/published` — ativação 100% local via `DevicePatchService.apply` (`SwagFunctionsView.swift:255-295`).

> **Nenhum dos patches exibidos no app está "cadastrado" no sentido do backend.** Eles existem como arquivo + string no IPA.

---

## 3. Etapa 3 — Configuração publicada (`GET /config/published`)

### 3.1 O que a API de produção devolve (HTTP 200, 992 bytes)

```
version: 2 · publishedAt: 2026-10-18T18:50:17.122Z
tabs: home [ elem-1 "Anti-Ban Protection" (toggle),
             elem-2 "Instant Patch Loader" (action) ],
      cleaner [ elem-3 "Cache Cleaner" (action) ]
hero/theme: DEFAULT_PAYLOAD do editor (ZROK Enterprise v2.0)
```

Mesmo conteúdo lido **no banco** (AppConfig `id='default'`): `draft` **idêntico** ao `published`; os 3 elementos com **`resourceId=AUSENTE`, `version=AUSENTE`, `status=AUSENTE`, `sha256=AUSENTE`, `targetBundleId=AUSENTE`**.

### 3.2 Análise

| Pergunta | Resposta | Classificação |
|---|---|---|
| De onde vem a config? | Linha única `AppConfig id='default'`, JSON `{draft, published, publishedVersion, publishedAt, devices}` (`data.service.ts:523-556`) | COMPROVADA |
| Quais recursos ela referencia? | **Nenhum** — nenhum elemento tem `resourceId` | COMPROVADA |
| Quais identificadores usa? | `elem-1/2/3` (ids de placeholder, ≠ resourceId) | COMPROVADA |
| Quais versões informa? | **Nenhuma** (`version` ausente em todos) | COMPROVADA |
| Patches na config sem versões publicadas? | **Sim — 100%** (3/3 elementos sem resourceId/versão; 2 deles `type: "action"`) | COMPROVADA |
| Referências a arquivos inexistentes? | Nenhuma (não há resourceId que aponte para arquivo) | COMPROVADA |
| Divergência config × banco? | **Sim: 3 elementos no catálogo × 0 recursos no banco** — placeholders estáticos sem contraparte | COMPROVADA |

### 3.3 Observações críticas

1. **Snapshot legado que viola o contrato atual:** os elementos `type:"action"` **sem `resourceId`** seriam **rejeitados hoje** pela guarda de contrato (`validation.ts:113-120`, Missão 14) em qualquer `PUT /admin/config/draft`. Ele existe porque foi publicado em **18/10/2026** (data do commit `354ce23`), antes da guarda. A linha foi apenas *tocada* depois (`updatedAt` 19/12/2026 12:26 — sync de dispositivo, não mudança de conteúdo; `publishedVersion` segue **2** desde 18/10).
2. **Aparelho real está consumindo isso agora:** `devices=[{platform:"iOS", appVersion:"1.0.1", lastSyncedVersion:2, clientReportedStatus:"synced", matchesCurrentPublishedVersion:true, lastSyncAt:2026-12-19T15:26:16Z}]` — o app reporta **"sincronizado" com a v2**, ou seja, ele considera atualizado o catálogo que **não contém nenhum patch**.
3. `AppConfig` **não foi alterada** nesta missão (somente `SELECT`).

---

## 4. Etapa 4 — Fluxo completo de publicação e onde ele pode falhar

### 4.1 Rastreamento (frontend → iOS)

```
1. Cadastro      POST /admin/feature (Zod featureCreateSchema)      admin.controller.ts:31 → Feature row
2. Upload .3105  POST /admin/resource (multipart)
                 ├ multer 10 MB → magic `3105PATCH\0` (10 B)       admin.controller.ts:289,302-305
                 ├ Zod resourceCreateSchema (paths seguros)         validation.ts:25-39
                 ├ StorageService.saveFile → STORAGE_PATH/<uuid>    data.service.ts:190-211
                 └ tx: Resource + ResourceVersion('1.0.0')          data.service.ts:267-296
3. Nova versão   POST /admin/resource/:id/version
                 └ unicidade 3 níveis (pré-check, tx, @@unique)     data.service.ts:374-459 → 409 em duplicata
4. Publicar      POST /admin/patch/:featureId/publish
                 ├ 409 se sem resource/versão/arquivo              admin.controller.ts:172-191
                 ├ recomputa SHA-256 do arquivo → 500 se divergir  admin.controller.ts:218-225
                 └ upsert elemento (id=resourceId, sha256, version,
                    status, targetBundleId) em draft E published
                    + publishedVersion++                            data.service.ts:624-701
5. iOS consulta  GET /config/published (público) → valida schema   RemoteAppConfigSyncService.swift:123-162
                 → cache → ZrokPublishedTabsView renderiza
6. iOS ativa     POST /client/resource/:id/download {key,deviceId}
                 ├ gates: licença, deletedAt, enabled, categoria   api.controller.ts:114-143
                 ├ SHA-256 re-verificado → 500 INTEGRITY_ERROR     api.controller.ts:163-167
                 └ iOS re-valida sha256 + magic + AES-GCM → apply  ZrokPatchDownloadManager.swift:239-247
```

### 4.2 Onde uma publicação incompleta deixa patch "visível mas indisponível"

| # | Cenário | Efeito | Status |
|---|---|---|---|
| F1 | HS criado **sem** upload de `.3105` | Visível na lista do painel; `publish` → **409** "no resource"; nunca entra no catálogo | provável (fluxo real, teste cobre) |
| F2 | Upload feito mas **sem** publicar | Fora do catálogo; download por id ainda responde com licença (endpoint não checa publicação) | COMPROVADO no código (20.6 P3) |
| F3 | Publicado e depois **nova versão sem re-publicar** | Catálogo com `sha256` antigo → iOS rejeita o download (`integrityCheckFailed`) | COMPROVADO no código (20.6 P1) |
| F4 | **Estado atual de produção**: catálogo com `action` sem `resourceId` | Botão **desabilitado** + badge "Sem pacote" no app | **COMPROVADO — é o que acontece hoje** |
| F5 | Render com `./uploads` **efêmero** (sem `STORAGE_PATH` no `.env`, sem `render.yaml`) | Deploy/restart apaga arquivos → `publish` bloqueado (500) ou download 500 | PROVÁVEL (não verificável sem painel Render) |
| F6 | Container do jogo alvo indisponível no aparelho | Pré-voo do iOS bloqueia **antes** do download: "destino seguro não determinado" | COMPROVADO no código (`ZrokPublishedTabsView.swift:597-603`) |
| F7 | Feature desativada / categoria desativada / RED | Elemento com `enabled=false` ou 409 no download | COMPROVADO (testes `catalog_states`) |

**No caso real do usuário:** nenhuma das etapas 1–4 aconteceu (0 Features) — o fluxo parou antes do início. A publicação "incompleta" aqui é **ausência total**.

---

## 5. Etapa 5 — Comparação com o iOS

### 5.1 Componentes analisados (leitura estática; nenhum patch executado/modificado)

| Componente | Papel | Achado |
|---|---|---|
| `SwagFunctionsView.swift` (343 l.) | Aba "FUNÇÕES" (tab 1) | **Hardcoded**: 6 toggles fixos, arquivos do bundle, **zero rede/licença/publicação**. `toggleStates` é `@State` **não persistente** (defaults `false`, `:5-12`) |
| `ZrokPublishedTabsView.swift` (719 l.) | Aba "Catálogo" (tab 2) | Consome `/config/published`; `action` sem `resourceId` → badge "Sem pacote" + botão **desabilitado** (`:534-546,673`); `toggle` do JSON é **switch local** que não executa nada (`:691-716`) |
| `RemoteAppConfigSyncService.swift` | Fetch/validação/cache | Exige `version:Int`, `tabs`, `theme`, `order:Int` por elemento; falha → mantém cache (`:137-172`); poll 30 s + foreground |
| `ZrokPatchDownloadManager.swift` | Download/verificação | `POST /client/resource/:id/download`; SHA-256 do arquivo conferido antes do decode (`:239-247`); cache re-hasheado |
| `PatchPackageCodec.swift` | Formato `.3105` | Magic 10 B + bplist envelope; AES-256-GCM; schemaVersion 1–3; digests por arquivo |
| `DevicePatchService.swift` (97 l.) | apply/restore | **Sem rede**; `apply` exige `ContainerStore.resolveAppContainerPath(bundleID:)` |
| `ContainerStore.swift:93-131` | Resolução do alvo | `MCMActivateContainerPath` **ou** metadata-scan que **exige sandbox escape ativo** (`KernelExploit.hasSandboxAccess()`); senão `nil` → `targetAppUnavailable` |
| `validation.ts:84-136` | Contrato do backend | Bate com o parse do iOS; **guarda `action→resourceId` existe só no backend** (o snapshot legado a viola) |

### 5.2 Fluxo de ativação — aba FUNÇÕES (onde o usuário está)

```
onAppear → syncPersistedStates(): procura "HS XXX.3105" no bundle
           → se achou e há receipt aplicado → toggle ON, senão OFF   (:182-217)
toggle ON → activatePatch(): lê bundle → valida magic → decode
           → DevicePatchService.apply(project:)                       (:255-295)
             └ resolveAppContainerPath(alvo) pode falhar:
               MCM negado OU sandbox escape inativo → targetAppUnavailable
           → SUCESSO: toggle ON + alerta "✓ ativado"
           → QUALQUER ERRO: toggle REVERTIDO para false + alerta "Erro ao ativar …" (:287-293)
```

- **Nenhuma verificação de licença, dispositivo ou publicação nesta aba** — patches são locais.
- **Estado visual:** `@State` não persiste; ao reentrar na aba, `syncPersistedStates` só mantém ON se existir **receipt real** de aplicação — caso contrário volta a `false`.
- **Estado revertido após falha de ativação:** sim, por design (`:289`).

### 5.3 Resposta: a interface mostra patches sem garantir publicação?

**SIM — na aba "FUNÇÕES" (COMPROVADO).** Ela lista 6 patches que **nunca passaram por publicação**, sem qualquer verificação de backend, licença ou disponibilidade. Publicar pelo painel **não tem efeito algum** sobre essa aba.

Na aba "Catálogo", o comportamento é o contrário: sem `resourceId` publicado o botão nasce **desabilitado** — a interface **bloqueia** corretamente (hoje, os 3 placeholders aparecem como "Sem pacote"/switch inofensivo).

---

## 6. Etapa 6 — Logs e erros

### 6.1 O que foi analisado

| Fonte | Resultado |
|---|---|
| `AuditLog` de produção (18 registros) | **Nenhum** evento de Feature/Resource/Publish — só `LICENSE_*`, `DEVICE_LINKED`, `USERNAME_REGISTERED`. **Prova de que nenhum patch nunca foi criado/publicado** |
| `GET /config/published` (produção) | 200 + JSON legado (§3) — sem erro |
| `POST /client/resource/.../download` | **não exercitado** (exigiria chave de licença real — não utilizada) |
| Logs do Render (stdout) | **indisponíveis** — configuração 100% externa, sem `render.yaml`, sem credencial de painel neste ambiente |
| Logs do iOS (`log("patch: MHA-C2 …")`, alertas) | **indisponíveis** — só no aparelho |

### 6.2 O que falta para comprovar a causa exata do reset dos interruptores

1. **O alerta exibido no aparelho** ao tocar o interruptor ("Erro ao ativar …: \<descrição\>") — ele distingue: *(a)* "Arquivo .3105 não encontrado" (IPA sem os recursos), *(b)* "targetAppUnavailable" (container do jogo/sandbox indisponível), *(c)* erro de decode.
2. **Logs do dispositivo** com as linhas `patch: MHA-C2 resolved/could not resolve …` e `metadata scan skipped — sandbox access not active` (`ContainerStore.swift:93-131`).
3. **Logs de acesso do Render** para confirmar (ou excluir) tentativas de download em produção.
4. Versão exata do IPA instalado no aparelho (o build da Missão 19 contém os 6 `.3105`; um build anterior pode não conter).

> **Nenhum token, senha ou credencial foi solicitado ou impresso.**

---

## 7. Etapa 7 — Catálogo iOS × Gestão de HS

| | **Gestão de HS** (aba "Patches .3105"/"Gestão de HS") | **Catálogo iOS** (aba "Catálogo iOS") |
|---|---|---|
| Componente | `PatchesView.tsx` + `ResourcesView.tsx` | `AppEditorView.tsx` (1.159 l.) |
| Endpoints | `/admin/feature*`, `/admin/resource*`, `/admin/patch/:id/publish\|unpublish` | `/admin/config`, `/admin/config/draft`, `/admin/config/publish` |
| **Fonte oficial dos recursos** | **ESTA** — `Feature`/`Resource`/`ResourceVersion` + arquivos em storage | não manipula recursos |
| **Fonte oficial das configurações** | grava elementos **derivados** dos recursos (com `resourceId`, `sha256`, verificação de integridade) | **ESTA** para layout/tema/abas (draft → published) |
| Pode sobrescrever a outra? | `unpublish` remove de draft+published; `saveDraft` do editor pode **reintroduzir/remover** elementos manualmente | **Sim** — o editor pode apagar/editar elementos publicados pela Gestão (caminho alternativo de "despublicar") |
| Publica versão? | sim (`publishedVersion++` a cada publish/unpublish/sync) | sim (`publish` copia draft→published e bumpa) |

**Conclusão (nada removido nesta missão):** a **interface oficial de publicação de patches deve permanecer a "Gestão de HS"** — é a única que valida arquivo, integridade e vincula `resourceId`. O **Catálogo iOS** deve permanecer como editor de **layout/tema/abas**; sua capacidade de editar elementos com `resourceId` é a origem da divergência de escopo apontada na 20.6 (P8) e recomenda-se restringi-la em missão de correção própria.

---

## 8. Etapa 8 — Testes

| Suíte | Resultado | Ambiente |
|---|---|---|
| `backend` (`npm test`) | **255/255 PASS · 19 suítes** | Prisma mockado + 1 suíte real em Docker `postgres:15-alpine` isolado + storage `/tmp/opencode/zrok-test-storage` |
| `web` (`npm test`) | **29/29 PASS** | Vitest/jsdom |

- Nenhum dado real alterado; nenhum patch fictício publicado em produção; nenhum SQL de escrita no Supabase (apenas SELECTs descritos na §2/§3).
- **HTTP 200 não foi usado como prova de disponibilidade** — o 200 de `/config/published` apenas comprovou o *conteúdo* (§3), que é justamente o problema.

---

## 9. Etapa 9 — Diagnóstico final

| # | Pergunta | Resposta | Classificação |
|---|---|---|---|
| 1 | Existem patches cadastrados? | **Não em produção** (0 `Feature`). Os 6 HS_* existem apenas hardcoded no app | **COMPROVADA** |
| 2 | Existem arquivos `.3105` armazenados? | **Não no storage de produção** (0 `Resource`). Os 6 `.3105` (47–64 KB, magic OK) existem no repositório e **no bundle do IPA** | **COMPROVADA** |
| 3 | Existem versões registradas? | **Não** (0 `ResourceVersion`) | **COMPROVADA** |
| 4 | Alguma versão está publicada? | **Não** — o catálogo v2 (18/10/2026) só tem 3 placeholders **sem** `resourceId`/versão/arquivo | **COMPROVADA** |
| 5 | O que o iOS recebe? | `{"version":2, …, tabs:[elem-1 toggle, elem-2 action, elem-3 action]}` — **nenhum resourceId, versão, sha256 ou status**; aparelho reporta `synced v2` | **COMPROVADA** |
| 6 | Os patches exibidos têm versões disponíveis? | **Não** — os HS_* da aba FUNÇÕES não têm nenhuma versão/backend; os do catálogo não têm recurso publicado | **COMPROVADA** |
| 7 | Por que os interruptores voltam para desligado? | **PROVÁVEL (2 mecanismos, ambos comprovados no código):** *(a)* aba FUNÇÕES: `@State` não persiste + qualquer falha em `activatePatch` **reverte para false** (`SwagFunctionsView.swift:289`) — falha típica: container do jogo indisponível (MCM/sandbox escape, `ContainerStore.swift:93-131`) ou arquivo ausente no IPA; *(b)* aba Catálogo: ações nascem **desabilitadas** ("Sem pacote") e o que parece interruptor é switch local sem efeito. **Falta** (§6): alerta + logs do aparelho para isolar (a) de (a') | **PROVÁVEL** (lacunas de log documentadas) |
| 8 | A causa está no painel, backend, armazenamento, configuração ou iOS? | **Multi-camada:** (i) **operacional — causa raiz primária:** nada foi publicado (nunca se usou o painel; AuditLog confirma); (ii) **iOS:** a aba que exibe os HS_* é hardcoded e **ignora o backend** — publicar nunca a fará funcionar; ativação local exige container do jogo + sandbox escape; (iii) **configuração:** snapshot legado de 18/10 com `action` sem `resourceId` (estado atual: "Sem pacote"); (iv) backend/armazenamento/testes: **íntegros** (255/255) — não são a causa | **COMPROVADA** (camadas i–iii) |
| 9 | O que corrigir primeiro? | **1)** Decidir a arquitetura da aba de patches (remover/redirecionar a hardcoded para o catálogo — exige autorização e novo IPA); **2)** publicar o primeiro patch real pelo painel (§9.10); **3)** limpar/substituir o snapshot legado da `AppConfig` pelo fluxo oficial; **4)** assegurar armazenamento **persistente** no Render antes do primeiro upload (`STORAGE_PATH` efêmero, risco F5); **5)** restringir o editor do Catálogo a layout/tema | **COMPROVADA** (ordem por dependência) |
| 10 | Sequência segura para o primeiro patch | Ver §9.1 | **—** |

### 9.1 Sequência segura (para autorização futura — **não executada**)

1. **Pré-checagem no Render:** confirmar se existe disco persistente para `STORAGE_PATH` (hoje default `./uploads`, efêmero); se não, configurar antes de qualquer upload.
2. Login no painel web (JWT).
3. Criar **categoria** (ex.: "HS") — hoje 0.
4. Criar o **HS** + enviar o `.3105` (magic `3105PATCH\0`, ≤10 MB) pela aba Gestão de HS — cria `Feature`+`Resource`+`ResourceVersion`.
5. **Publicar** pela Gestão de HS (`POST /admin/patch/:id/publish`) — exige arquivo íntegro (SHA-256 conferido).
6. **Comprovar fora do painel:** `GET /config/published` deve passar a exibir o elemento com `resourceId`, `version`, `sha256`, `targetBundleId` (o badge "Publicado" sozinho não basta).
7. No iOS, usar a **aba Catálogo** (não a FUNÇÕES hardcoded): elemento com `resourceId` → pré-voo do container → `Executar` → download com chave+dispositivo → verificação de SHA-256 → apply.
8. Confirmar receipt/`ZrokPublishedProjectID_<resourceId>` e o badge "• Aplicado".
9. Repetir publish após cada nova versão (regra F3).
10. **Não usar a aba FUNÇÕES** como via de publicação — ela é independente do backend e continuará falhando até que a arquitetura seja corrigida (item 9/§5).

---

## 10. Classificação das descobertas

| Descoberta | Classificação |
|---|---|
| 0 Features / 0 Resources / 0 Versions / 0 Categories em produção | **COMPROVADA** (SELECT direto,19/12) |
| Catálogo publicado = placeholders sem `resourceId` (v2, 18/10/2026) | **COMPROVADA** (API + banco) |
| AuditLog sem qualquer evento de publicação | **COMPROVADA** |
| HS_* vêm de `SwagFunctionsView` hardcoded + bundle, sem rede | **COMPROVADA** (código + artefato da Missão 19) |
| Aparelho iOS real sincronizado com v2 ("synced") | **COMPROVADA** (devices no AppConfig) |
| Botões de ação do catálogo nascem desabilitados ("Sem pacote") | **COMPROVADA** (código iOS) |
| Mecanismo exato do reset dos toggles no aparelho do usuário | **PROVÁVEL** (2 caminhos no código; falta alerta/log do dispositivo) |
| `STORAGE_PATH` efêmero no Render apagaria uploads | **PROVÁVEL** (sem `render.yaml`/painel para confirmar) |
| Divergência de escopo Gestão × Catálogo pode sobrescrever elementos | **PROVÁVEL** (mecanismo no código; não observado em uso — nunca houve publicação) |
| Backend com falha técnica de publicação | **NÃO COMPROVADA** (255/255 testes; fluxo íntegro) |

---

## 11. Restrições atendidas

Nenhum SQL de escrita · nenhuma publicação · nenhum upload · nenhuma alteração de licença/`AppConfig`/código · nenhum deploy · nenhuma migration · nenhum commit/push · nenhuma exclusão · nenhum patch executado ou modificado · nenhum segredo impresso. Somente `SELECT`, leitura de arquivos, `GET` público e testes em ambiente isolado.

---

*Relacionados:* `RELATORIO_MISSAO_20_5.md` (reconciliação) · `RELATORIO_MISSAO_20_6.md` (auditoria do painel) · `AUDITORIA_IPA_19.md` (conteúdo do bundle) · `RELATORIO_CATALOGO_DINAMICO_17_1.md` §4.1 (aba hardcoded já documentada)
