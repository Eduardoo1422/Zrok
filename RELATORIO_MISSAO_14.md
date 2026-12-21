# RELATÓRIO — MISSÃO 14: Cadeia completa (painel → backend → PostgreSQL → storage → API → iOS) e catálogo 100% dinâmico

**Data:** 11/12/2026
**Branch:** `fix/missao-9-licencas-e-estabilidade` @ `afdbb71` (sem commits — tudo preservado como estado não commitado)
**Escopo lido antes de iniciar:** `RELATORIO_MISSAO_13.md` (regras e pendências da Missão 13)

> **Classificação de prova (regra da missão):** este relatório separa
> **(1) dinamismo de EXIBIÇÃO** (um patch publicado no painel aparece no app
> sem rebuild) de **(2) dinamismo de EXECUÇÃO** (o app baixa e aplica o
> pacote de verdade). O item (1) está **provado no backend/HTTP** e
> **revisado estaticamente no iOS**; o item (2) está **provado no backend**
> (download real com hash conferido) e **NÃO provado no iOS** (não há
> toolchain Apple neste ambiente — ver seções D e E).

---

## A. Estado inicial

### A.1 Git e trabalho anterior
- Branch `fix/missao-9-licencas-e-estabilidade`, HEAD `afdbb71`, staging **vazio**.
- Antes desta missão: **27 arquivos modificados + 15 não rastreados** (`2866+/330−`),
  inalterados desde o fim da Missão 13 (nenhuma divergência de estado).
- Missões 1–13 **preservadas**: nada de `git reset`, `git clean`, checkout
  destrutivo, commit ou push foi usado.

### A.2 Audição (Etapa 1) — mapa de dependências da cadeia

**Backend/painel (confirmado por leitura de código):**
| Ponto | Evidência |
|---|---|
| Publicação **não** verificava arquivo/SHA/versão | `admin.controller.ts` `publish`: escolhia o recurso mais novo e publicava mesmo sem versão (`version: undefined`) ou com arquivo ausente/corrompido |
| Rename **não** propagava ao catálogo | `FeatureService.update` só espelhava `enabled` |
| Download de arquivo ausente respondia **401 enganoso** | `StorageService.getFilePath` lança fora do `try` → `catch` genérico do download respondia `401` |
| Elementos demo `action` **sem** `resourceId` | `DEFAULT_APP_CONFIG` (`elem-2`, `elem-3`) + config local → iOS caía no fallback `?? elemId` → download 404 (“patch falso”) |
| Painel já auto-atualizava | `PatchesView.tsx` chama `loadData()` após **todas** as mutações (linhas 165, 180, 193, 212, 221, 240) |

**iOS (auditoria completa em subagente, 10 perguntas):**
| # | Achado | Gravidade |
|---|---|---|
| 1 | **`ZrokPublishedTabsView` nunca era instanciada** (nenhum call site; `SwagBottomNavView` só Home/Patches) → o catálogo publicado era **código morto** | **CRÍTICO** |
| 2 | Download **sem** verificação de SHA-256 esperado | ALTO |
| 3 | `version` do elemento lido como `String` (backend envia `String` ✓ — o `Int` é só o `publishedVersion` raiz) | BAIXO (confirmado) |
| 4 | **Sem** pré-condição de sandbox/kernel antes de aplicar (iOS 26+ → `targetAppUnavailable`/`applyFailed` sem explicação) | ALTO |
| 5 | Fallbacks silenciosos `resourceId ← element.id` (`ZrokPublishedTabsView:63,104,145`) | MÉDIO |
| 6 | Falha de sync invisível (`lastError/isSyncing/lastSyncAt` nunca lidos por nenhuma view; sem banner offline) | MÉDIO |
| 7 | Sem re-download em atualização de versão (botão fica “Restaurar” para sempre; re-execução morre em `projectAlreadyApplied`) | MÉDIO |
| 8 | Pacotes `.3105` protegidos por senha inaplicáveis (`password: nil`) | MÉDIO (limitação documentada) |
| 9 | Elemento sem `type` vira `toggle`; sem `enabled` vira `true` | BAIXO |
| 10 | `deviceIdentifier` inconsistente entre download (`ZrokDeviceUUID`) e validação de licença (`"ios-client-device"`) — só diverge no simulador | BAIXO |

### A.3 Divergência entre o relatório da Missão 13 / descrição da missão e o código
- A missão cita **cinco grupos embutidos** (HS Alto, Pescoço, Peito, **Holograma**,
  **Referência**). O código real (`SwagFunctionsView.swift`) tem **seis grupos**:
  HS ALTO, HS PESCOÇO, HS PEITO, HS BARRIGA, HS PESCOÇO + ANTENA, HS SACI.
  **“Holograma” e “Referência” não existem** — o único vestígio é o mock
  `"Hologram Vision"` em `Zrok/FeatureRepository.swift:83` (feature list UI órfã).
  **Nada foi inventado nem removido**: os seis grupos reais permanecem intactos.
- Pendências da Missão 13 que continuavam abertas e **foram tratadas aqui**:
  publicação sem validação, iOS não compilado, duplicados legados, staleness de 30s,
  estados de falha. Pendência **não** tratada por regra de missão: migrações de produção.

### A.4 Snapshot pré-mudanças (Etapa 12)
`/home/guest/Zrok-backups/missao-14-20261211/pre_changes/`
(`branch.txt`, `head.txt`, `git_status.txt`, `git_diff_stat.txt`, `source/` com 44 arquivos, `SHA256SUMS.txt`).

---

## B. O que foi implementado

### B.1 Etapa 2 — conteúdo do catálogo é dado, não código
- O catálogo iOS passa a ser **100% vindo do painel**: nenhum grupo embutido é
  listado como patch publicado; os seis grupos do `SwagFunctionsView` **não foram
  tocados** (hash idêntico ao snapshot pré-mudanças) e continuam com seu executor local.
- Nenhum código/executor existente foi removido antes de verificar dependências.

### B.2 Etapa 3 — contrato único do patch publicado
Contrato por elemento publicado, coerente em Prisma → backend → API → Swift → UI → executor → download:

| Campo | Origem | Onde é garantido |
|---|---|---|
| `id` | `Resource.id` | `ConfigService.publishPatchElement` |
| `resourceId` | `Resource.id` (uuid) | `buildElement` + **refine Zod** |
| `name`, `description`, `icon` | `Feature` | `buildElement` + espelho em rename |
| `version` | `ResourceVersion.version` | publish (bloqueado sem versão) |
| `enabled` | `Feature.enabled` | espelho automático (`syncPatchMetadata`) |
| `type` | sempre `"action"` para patch | `buildElement` |
| `status` | `Feature.status` (GREEN/YELLOW/RED) | `buildElement` + espelho |
| `sha256` | hash real do arquivo publicado | publish (verificado no storage) |
| `targetBundleId` | `ResourceVersion.targetBundleId` | publish (metadado de destino/compatibilidade) |

- **Zod não remove campos obrigatórios**: `appConfigSchema` valida os cinco
  campos novos e o `refine` **rejeita** `type: "action"` sem `resourceId`
  (mensagem explícita de violação de contrato).
- **Sem publicação sem `resourceId` válido** (409/400 explícitos) e o painel
  bloqueia criação manual de ação sem recurso (mensagem na própria UI).
- **Sem fallback silencioso de element id → resource id**: três ocorrências no
  iOS removidas (execução, limpeza de chave, recarga de recibo); elemento sem
  recurso mostra **“Sem pacote”** com botão desabilitado.
- **Testes de contrato obrigatórios:** `missao14_contract.test.ts` (C1 + A).

### B.3 Etapa 4 — fluxo de publicação/sincronização
Backend (passos 2–4 da missão):
1. Recurso escolhido **deve** ter versão armazenada → senão **409**
   (`no stored .3105 version`).
2. Arquivo **deve** existir no storage → senão **500** explícito (mensagem de re-upload).
3. SHA-256 do arquivo **deve** bater com o registrado → senão **500** de integridade.
4. Só então grava o elemento, com `sha256` e `targetBundleId`, e incrementa `publishedVersion`.

iOS:
- **Fetch no `init`** (não espera view), no **foreground** (`didBecomeActive`) e **polling de 30 s mantido** — *avaliação*: o payload é minúsculo (JSON de config), o custo é irrelevante frente ao benefício de propagar rename/disponibilidade em até 30 s, e o re-entrancy já é guardado por `isSyncing`.
- **Nunca substitui catálogo válido por resposta incompleta**: validação
  estrutural nível-elemento (`validateCatalogStructure`) rejeita a resposta inteira
  e **preserva o cache**; cache só é gravado após validação + aplicação.
- **Evita re-download**: cache local `ZrokPatchCache/<resourceId>-<sha256>.3105`,
  re-hashed antes de reutilizar; hash divergente → descarta e baixa de novo.
- **Atualização por versão**: versão aplicada persistida
  (`ZrokPublishedVersion_<resourceId>`) → badge **“Atualização disponível”** +
  botão **“Atualizar”** (restaura a antiga e baixa a nova — o executor recusa
  sobreposição `projectAlreadyApplied`).
- **Aviso de dados obsoletos offline**: banner “⚠️ Falha de sincronização —
  exibindo dados locais” + último horário de sync.

### B.4 Etapa 5 — execução real com validações
Já existentes (verificados, **não** reescritos): magic bytes `3105PATCH\0`,
validação estrutural do codec (schema 1–3, AAD, AES-GCM, digests, bundle IDs e
caminhos canônicos, alvos duplicados), precondições do executor (containment,
symlink, ocupação, journal/backup/rollback com verificação de digest pós-escrita).
Adicionados:
- **Pré-voo de destino antes do download** com `targetBundleId` do catálogo:
  `ContainerStore.resolveAppContainerPath` + `isApplicationContainerPath` →
  bloqueio com mensagem compreensível quando o destino não pode ser determinado com segurança.
- **Gate de permissão/sandbox** em iOS 26+ (`KernelExploit.requiresSandboxEscape`
  ⇒ exige `hasSandboxAccess()`) com erro explícito em vez de falha genérica.
- **Mapeamento de erros do executor**: `projectAlreadyApplied` → instrução
  clara de restaurar; demais → “Erro ao aplicar patch…”, nunca classificado
  como falha de decodificação.
- **Limitações documentadas (sem inventar executor universal):**
  - o executor é **genérico de substituição de arquivos/diretórios dentro de
    containers de apps** — não há suporte a injeção de código nativo; uma nova
    categoria que exija código nativo **não roda** sem Swift nativo novo;
  - pacotes `.3105` **protegidos por senha não podem ser aplicados** por este
    app (`decode(password: nil)`) — publicação de pacote protegido é inaplicável hoje;
  - nenhum “executor universal” foi criado.

### B.5 Etapa 6 — ciclo de vida completo no painel
Estados de disponibilidade com comportamento definido (documentado na UI e no backend):

| Estado | Como surge | Comportamento |
|---|---|---|
| **Disponível** (GREEN + habilitado) | padrão | download 200, execução permitida |
| **Em manutenção** (YELLOW) | `status` | download 200 (aviso na interface) |
| **Em desenvolvimento** (RED) | `status` | download **409 `PATCH_IN_DEVELOPMENT`** |
| **Desativado** (`enabled=false`) | toggle | some do catálogo público, elemento `enabled=false`, download **404** |

- Rename preserva o **ID permanente** e propaga ao catálogo publicado **sem re-publicar** (bump de `publishedVersion` só quando algo muda).
- Substituição = nova `ResourceVersion` com **histórico preservado** (1.0.0, 1.1.0…) e re-publicação atualiza `version`/`sha256` do elemento.
- Remoção **bloqueada enquanto ativo** (**409 `PATCH_ENABLED`**), removida com
  desativação prévia → sai do catálogo publicado, **linhas e arquivos preservados**
  (política de retenção explícita: nada é apagado), **restaurável**.
- Estados da UI do painel traduzidos para PT com o significado de cada um.

### B.6 Etapa 7 — recursos duplicados (investigação, sem auto-delete)
- Consulta real: **0 features com mais de 1 recurso** (nenhuma duplicação estrutural local).
- **58 dos 59 resources compartilham o mesmo SHA-256** → duplicação de *conteúdo*
  legado entre features diferentes (artefatos do fluxo antigo), não duplicação estrutural.
- **Regra única definida:** `Feature → Resource → ResourceVersion → Catálogo publicado → Download iOS`.
- **Estratégia de consolidação testada sem perda de histórico** (teste `DUP`):
  publicação escolhe **deterministicamente** o recurso mais recente e **nada é
  apagado** — ambos os resources e todas as versões permanecem; consolidação
  futura seria **manual/assistida**, nunca automática.

### B.7 Etapa 8 — tratamento de erros
Códigos/estados cobertos (backend → iOS → painel): upload interrompido/inválido
(400 magic bytes), hash divergente (500 `INTEGRITY_ERROR`), arquivo ausente
(500 `STORAGE_ERROR`), versão duplicada (409), recurso/published inexistente
(404/409), falha de DB/storage/publicação/sync (500 + banner), catálogo inválido
(iOS rejeita e preserva cache), pacote incompatível (`Pacote incompatível` /
erro de decodificação), falha de aplicação (`Falha de aplicação`), patch
desativado/removido (`Indisponível`), perda de conexão (`Falha de sincronização`),
RED (`PATCH_IN_DEVELOPMENT`), sem `resourceId` (“Sem pacote”).
**Nenhum loading infinito** e **nenhum patch aparece como disponível** quando o
arquivo não baixa ou o pacote não valida.

### B.8 Etapa 11 — painel só com endpoints reais
- `PatchesView`/`AppEditorView` usam exclusivamente `services/api.ts`
  (nenhum array fixo/mock — grep negativo).
- Todas as operações (list/create/upload/publish/details/history/rename/replace/availability/remove/restore) **recarregam os dados** após o sucesso.
- O painel continua **apenas patches + config** (sem chaves/gerência de licença).

---

## C. Fluxo completo (como fica depois da Missão 14)

```
Painel web (PatchesView/AppEditorView)
   │  POST /admin/feature · POST /admin/resource (multipart .3105, magic validado)
   │  POST /admin/resource/:id/version (substituição, histórico preservado)
   │  PUT  /admin/feature/:id (rename/disponibilidade/status) ── espelho automático ao catálogo
   ▼
Backend (Express + Zod)
   │  POST /admin/patch/:id/publish
   │    1) recurso tem versão?            → 409 se não
   │    2) arquivo existe no storage?     → 500 se não
   │    3) SHA-256 bate?                  → 500 se não
   │    4) grava elemento {id, resourceId, name, description, version,
   │       enabled, type:"action", status, sha256, targetBundleId}
   │       e incrementa publishedVersion
   ▼
PostgreSQL (Feature → Resource → ResourceVersion → AppConfig.draft/published)
   │  GET /config/published  →  { version, config }   ← contrato iOS
   │  POST /client/resource/:id/download (licença no corpo)
   │      gates: 404 desativado · 409 RED · 500 storage/integridade
   ▼
iOS (aba "Catálogo" — ZrokPublishedTabsView, agora MONTADA na navegação)
   sync: init + foreground + 30 s · valida estrutura · preserva cache válido
   execução: sem resourceId → "Sem pacote" (sem fallback silencioso)
             pré-voo do container alvo (targetBundleId)
             baixa → confere SHA-256 publicado → cache local (sem re-download)
             gate de sandbox (iOS 26+) → magic bytes → codec → executor
             (backup/journal/rollback) → recibo + versão aplicada persistidos
```

**Regra única (Etapa 7):** `Feature → Resource → ResourceVersion → Catálogo publicado → Download iOS`.

---

## D. Testes executados (comando · resultado · evidência · tipo)

| # | Comando | Resultado | Evidência | Tipo |
|---|---|---|---|---|
| 1 | `cd backend && npx tsc --noEmit` | **exit 0** (0 erros) | execução desta sessão | Compilação (TS) |
| 2 | `cd backend && npm test` | **161/161 testes, 11 suítes** | saída do jest | **Integração real** (PostgreSQL local + Express real via supertest) |
| 3 | `npx jest src/tests/missao14_contract.test.ts` | **14/14** | arquivo `backend/src/tests/missao14_contract.test.ts` | **Integração real** |
| 4 | `npx prisma validate` | **schema válido** | saída do prisma | Estática |
| 5 | `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code` | **“No difference detected”** (exit 0) | saída do prisma | Migrações |
| 6 | `cd web && npx tsc -b` | **exit 0** | execução | Compilação (TS) |
| 7 | `cd web && npx vite build` | **build ok** (275 kB) | saída do vite | Build |
| 8 | `cd web && npx oxlint src` | **exit 0** (só warnings pré-existentes) | saída do lint | Lint |
| 9 | Smoke **vivo** da Etapa 11 (`ts-node src/app.ts` + 15 chamadas curl) | **14× HTTP 200 + 1× 409 intencional**, download 200 com 39 bytes e SHA batendo, `publishedVersion 63→67`, cleanup ok | `Zrok-backups/missao-14-20261211/post_changes/evidence/etapa11_live.txt` | **Integração real (HTTP ao vivo)** |
| 10 | `sha256sum -c` dos snapshots | pós: **51/51 conferem**; pré: **44/44 cópias íntegras**; 33 arquivos inalterados desde o pré, 7 alterados (exatamente os da Missão 14) | `pre_changes/SHA256SUMS.txt`, `post_changes/SHA256SUMS.txt` | Evidência de backup |
| 11 | `swiftc`/`swift`/`xcodebuild`/`xcrun` | **AUSENTES** (Linux) | `command -v` → todos ausentes | **iOS NÃO compilado** |
| 12 | Revisão estática dos 5 arquivos Swift alterados (leitura integral + correção de 1 erro real: `self.` obrigatório em closure escapante) | sem compilador — **não é prova de compilação** | seção E | Estática |

### D.1 Cenários A–H (Etapa 9) — todos no arquivo `missao14_contract.test.ts`

| Cenário | Teste | Resultado | O que prova |
|---|---|---|---|
| **A** — primeiro patch | `A. primeiro patch: create → upload → publish → catálogo → download` | ✅ | catálogo antes (ausente) → publish → elemento completo no `GET /config/published` → round-trip no Zod sem strip → download 200 com SHA publicado → removido após dispose |
| **B** — patch que nunca existiu | `B. …aparece no catálogo sem rebuild` | ✅ | contagem do catálogo **+1** por publicação (catálogo é **dado**, não código); nenhum `action` sem `resourceId`; remoção some do catálogo |
| **C** — rename | `C. rename propaga … sem re-publicar` | ✅ | nome novo no catálogo, `resourceId` intacto, `publishedVersion` incrementado, ID permanente |
| **D** — substituição | `D. substituição: nova versão … histórico preservado` | ✅ | 2 versões no banco e no disco, elemento com `1.1.0`+SHA novo, download serve os bytes novos e não os antigos |
| **E** — desativação | `E. desativação: some do catálogo … download 404` | ✅ | some de `getAll`, elemento `enabled=false`, 404; reativação restaura |
| **F** — falha de conexão | `F. recusa de conexão real + sync-status offline/error` | ✅ | `ECONNREFUSED` real em porta fechada + contrato de relato de falha aceito (`offline`/`error`) e payload inválido recusado |
| **G** — pacote inválido | `G. upload sem magic bytes → 400` | ✅ | erro explícito, nenhuma versão criada |
| **H** — pacote corrompido/ausente | `H. storage corrompido/ausente → 500 explícito` | ✅ | `STORAGE_ERROR` (ausente) e `INTEGRITY_ERROR` (corrompido), publicação também bloqueada, volta a funcionar ao restaurar |

**Guardas adicionais:** `C1` (contrato Zod), `P1` (409 sem versão), `P2` (500 sem arquivo),
`P3` (500 SHA divergente), `S1` (GREEN/YELLOW/RED), `DUP` (duplicados).

**Limite honesto:** nenhum teste acima executa o app iOS — o download/aplicação
em dispositivo é **não comprovado** (seção E/F).

---

## E. iOS — seção separada (Etapa 10 + revisão estática)

### E.1 Ambiente Apple
`swiftc`, `swift`, `xcodebuild`, `xcrun` **ausentes**; `/Applications` inexistente
(Linux `6.7.0-keepos x86_64`). **Não há como compilar nem instalar iOS aqui.**
**Nada foi simulado**: não há build, não há “iOS pronto”.

**O que falta para validação Apple:** Mac com Xcode 15+, signing de desenvolvedor,
iPhone físico pareado (iOS 17+; usar iOS 26+ para exercer o gate de sandbox),
backend local acessível do iPhone e uma licença local.

**Script de teste em dispositivo real preparado:**
`scripts/teste_dispositivo_missao_14.sh` — build `xcodebuild` com falha explícita
se `BUILD SUCCEEDED` não aparecer, instalação/lançamento via `xcrun devicectl`,
captura de console e **checklist manual dos cenários A–H + estados de UI + gate
de sandbox**, com destino de evidências em `missao-14-evidencias-ios/`.

### E.2 Arquivos alterados (revisão estática — NÃO compilados)
| Arquivo | Mudança |
|---|---|
| `Zrok/ActivationView.swift` | **3ª aba “Catálogo” monta `ZrokPublishedTabsView`** (corrige o achado CRÍTICO: catálogo era código morto) |
| `Zrok/SwagBottomNavView.swift` | 3 abas: Home / Patches / Catálogo |
| `Zrok/ZrokPublishedTabsView.swift` | sem fallback `?? elemId`; badge “Sem pacote”; passa `sha256`/`targetBundleId`; fluxo **Atualizar** + “Atualização disponível”; `version` com parse tolerante; banner de falha de sync; limpeza de chaves por `resourceId` real; folga inferior p/ nav bar |
| `Zrok/ZrokPatchDownloadManager.swift` | erros `notAvailable`/`integrityCheckFailed`; **verificação SHA-256** antes de decodificar; **cache local** (sem re-download); caminho de aplicação compartilhado; **gate de sandbox iOS 26+**; mapeamento de erros do executor; 404/`STORAGE_ERROR`/`INTEGRITY_ERROR` tipados |
| `Zrok/RemoteAppConfigSyncService.swift` | fetch **no init**; **validação estrutural nível-elemento** (resposta incompleta nunca substitui cache válido) |

### E.3 O que **NÃO** está comprovado (e não será afirmado)
1. **Compilação Swift** (sem toolchain) — a revisão estática encontrou e corrigiu
   1 erro real de compilação (`self.` em closure escapante), mas **isso não substitui o compilador**.
2. **Dinamismo de exibição em dispositivo** — provado no backend/HTTP; no iOS é
   revisão estática do consumo de `GET /config/published`.
3. **Execução funcional em dispositivo** (download → SHA → codec → executor → recibo → restauração) — **não executado**.
4. Estados de UI reais (Carregando/Baixando/Pronto/…) — implementados, não exercitados.

---

## F. Pendências

1. **iOS não compilado e não executado** — bloqueio de ambiente (Etapa 10). Executar `scripts/teste_dispositivo_missao_14.sh` em um Mac com dispositivo real.
2. **Migrações de produção não aplicadas** (proibido pela missão) — as 3 migrações locais continuam pendentes em produção.
3. **Sem runner de testes web** (instalação proibida) — painel verificado por `tsc/build/lint` + smoke HTTP ao vivo; sem E2E de navegador.
4. **Pacote `.3105` protegido por senha é inaplicável** neste app (`password: nil`) — limitação documentada, sem inventar UI de senha.
5. **Executor limitado a substituição de arquivos em containers** — categoria exigeindo código nativo não roda sem Swift novo (por design; sem executor universal).
6. **`deviceIdentifier` divergente entre download e validação de licença** apenas no fallback de simulador (`ZrokDeviceUUID` vs `"ios-client-device"`) — não alterado para não tocar fluxos de licença sem compilador.
7. **Elemento com `type` desconhecido cai para `toggle`** e `enabled` ausente vira `true` no iOS (validação de elementos cobre apenas campos obrigatórios).
8. **Polling de 30 s mantido** (avaliado e justificado em B.3) — se desejar, pode virar “fetch apenas ao foreground”.
9. **58/59 resources com o mesmo SHA-256** (legado) — consolidação apenas manual; nada foi apagado.
10. **Divergência de grupos**: “Holograma”/“Referência” não existem no código (seção A.3).
11. **`license.test.ts` limpa `auditLog` em `beforeEach`** — corrida entre suítes pré-existente (Missão 13), não tratada aqui.
12. Painel: auto-refresh verificado por leitura de código + endpoints reais; **sem** teste de UI automatizado.

---

## G. Backups (Etapa 12)

| Snapshot | Caminho | Conteúdo | SHA-256 do `SHA256SUMS.txt` |
|---|---|---|---|
| **Pré-mudanças** | `/home/guest/Zrok-backups/missao-14-20261211/pre_changes/` | branch/HEAD/status/diff + 44 arquivos + hashes | `ae582a006e955dff74f52d6277fb9986b22edf5a9a57c4000e6945ddb1fe491b` |
| **Pós-mudanças** | `/home/guest/Zrok-backups/missao-14-20261211/post_changes/` | branch/HEAD/status/diff + **51 arquivos** + evidências + hashes | `340bb5b3ce59a67781d35d4f79cb7bd82fc0a216163a56a26ff6d4a7137dd21c` |

Cópia deste relatório arquivada em
`/home/guest/Zrok-backups/missao-14-20261211/post_changes/RELATORIO_MISSAO_14.md`,
com o respectivo hash em `REPORT_SHA256.txt` (o relatório fica fora do
`SHA256SUMS.txt` para evitar auto-referência circular).

**Verificações finais:**
- Cópias do snapshot pré: **44/44 íntegras** (`backup_pre_integro=44 diverge=0`).
- Snapshot pós vs. árvore de trabalho: **51/51 conferem** (`diverge=0`).
- Arquivos do repositório vs. hashes pré-mudanças: **33 inalterados**, **7 alterados**
  (`admin.controller.ts`, `api.controller.ts`, `data.service.ts`, `validation.ts`,
  `ZrokPatchDownloadManager.swift`, `ZrokPublishedTabsView.swift`, `PatchesView.tsx`)
  — exatamente os alvos desta missão; os 4 “caminho ausente” do snapshot pré são
  alias `backend_prisma_migrations/` → `backend/prisma/migrations/` e **conferem** ao mapear.
- Alterações **só da Missão 14** (arquivos que ela criou/modificou e não estavam
  no snapshot pré): `missao14_contract.test.ts` (novo), `scripts/teste_dispositivo_missao_14.sh` (novo),
  `ActivationView.swift`, `RemoteAppConfigSyncService.swift`, `SwagBottomNavView.swift`, `AppEditorView.tsx`.

---

## H. Estado final do Git

```
branch : fix/missao-9-licencas-e-estabilidade
HEAD   : afdbb71            (zero commits — nada commitado/pushed)
staging: vazio
status : 48 linhas (31 modificados + 17 não rastreados)
diff   : 31 files changed, 3394 insertions(+), 375 deletions(-)   [acumulado M13+M14]
```

Comparação com o fim da Missão 13 (42 linhas: 27 M + 15 ??): **+4 modificados**
(`ActivationView.swift`, `RemoteAppConfigSyncService.swift`, `SwagBottomNavView.swift`,
`AppEditorView.tsx`) e **+2 não rastreados** (`backend/src/tests/missao14_contract.test.ts`,
`scripts/teste_dispositivo_missao_14.sh`) — ou seja, **11 arquivos modificados e 2 criados**
pela Missão 14, sem descartar nada das missões anteriores.

**Verificação final:** backend `tsc` 0 · **161/161 testes (11 suítes)** · `prisma validate` ok ·
`migrate diff` sem diferenças · web `tsc` 0 · `vite build` ok · `oxlint` 0 ·
smoke HTTP ao vivo 15/15 passos · snapshots SHA-256 conferidos · **iOS não compilado (pendência explícita)**.
