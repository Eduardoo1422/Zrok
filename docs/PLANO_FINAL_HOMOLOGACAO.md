# PLANO FINAL DE HOMOLOGAÇÃO — ZROK EXTERNAL (Missão 24)

> **Baseado no estado real auditado em 20/12/2026** (não em presunções):
> branch `build/missao-19-ipa` @ `8b93c9c`, 56 entradas em working tree,
> regressão executada nesta missão (números reais abaixo), artefato iOS
> mais recente auditado, código de armazenamento verificado funcionalmente.
> **Nada de produção foi alterado.**

---

## A. Concluído e comprovado

Itens com evidência executável **já verificada nesta missão** (números reais):

| Item | Evidência (Missão 24) |
|---|---|
| Migração para catálogo dinâmico (sem lista hardcoded, sem `.3105` no bundle) | pbxproj: **104 fileRefs resolvem, 84 Sources válidos, Resources = só Assets+Localizable, 0 `.3105`**; suíte estática iOS **17/17** |
| Correções de pré-compilação da M23 preservadas | `SwagFunctionsView` ausente; linhas órfãs ausentes; chaves **218/218** balanceadas; assinatura/config intactas (`Automatic`, target 16.0, bundle `com.apple.mobile.MobileHouseArrest`) |
| Suporte a `schemaVersion 9` no codec iOS | `supportedSchemaVersions = [1,2,3,9]` presente; suíte do codec com os **6 pacotes reais: 32/32** |
| Abstração de armazenamento + sonda de boot | `verifyStorageReady()` antes do `listen`; verificação funcional **35/35** (3 modos: efêmero avisa / driver inválido FATAL / roundtrip SHA ok) |
| Fluxo de publicação ponta a ponta (isolado) | **33/33** (`missao22_publication_flow` 12 + `missao21_dynamic_catalog` 9 + `patch_lifecycle` 12) — inclui entrega byte-exata da versão anunciada e bloqueio `PATCH_NOT_PUBLISHED` |
| Integridade no catálogo derivado | Código: `getPublishedCatalog()` relê o arquivo, recalcula SHA-256 e **descarta** o elemento em divergência (log `[catalog] element dropped`) |
| Regressão geral completa | Backend **278/278 (21 suítes)** · `tsc` **0 erros** · Web **43/43** · iOS estático **17/17** · Codec **32/32** |
| Funcionalidades preservadas | Bot (`bot` suite), keys (`key_contract`), licenças com **pausa `LICENSE_PAUSED`, revogação `LICENSE_REVOKED`, limite `DEVICE_LIMIT_REACHED`** explícitos em teste, auth/anti-brute-force (`security_rate_limits` 4 casos), painel admin (`config`/`editor_workflow`/`catalog_*`) |
| Arquitetura respeitada | Bot: **único comando `/start`** + operações por `Markup.inlineKeyboard` (nenhum slash command novo); Painel web roteado = `Dashboard/Patches/Resources/Categories/AppEditor/Settings` (só patches/config); `LicenseKeysView` **não roteada** (keys só no bot) |
| Documentação operacional | `docs/STORAGE_PERSISTENTE_RENDER.md`, `docs/GUIA_HOMOLOGACAO_RENDER.md` (**agora 100% Dashboard, sem Shell**), `docs/ROTEIRO_HOMOLOGACAO_IOS.md` (**glossário dos 4 estados + mapa das 8 verificações**), relatórios M21–M23 |
| Preservação e backups | 56 entradas sem perda (diff backup×atual = 0 perdidos); backups M21 `8839fc85…`, M23 `81536883…`, **M24 `cfeb8e40…`** (75.865.429 B), nenhum substituído |
| Nenhum commit/push/deploy | `git rev-list --count HEAD ^origin/…` = **0**; último run do Actions permanece de 18/12; `.env` mtime 16/12 intocado; 0 `supabase.co` |

**O que A. NÃO prova:** que o app compila agora, que roda em aparelho, ou
que a produção está persistente — são os itens B, C e D.

---

## B. Pendente de configuração manual pelo usuário (Dashboard do Render — sem Shell)

### B1. Persistent Disk no Render (BLOQUEIA B2 — fazer primeiro)

**O que falta:** o serviço de produção usa `STORAGE_PATH=./uploads` em
filesystem **efêmero** — a cada deploy/restart os pacotes `.3105` são
apagados (o boot já avisa com `[storage] AVISO: ... EFÊMERO`).

**Próxima ação exata** (passo a passo em `docs/GUIA_HOMOLOGACAO_RENDER.md`,
100% Dashboard):

1. Render Dashboard → serviço do backend → aba **Disk** → *Add Disk*
   (nome + tamanho; planos típicos a partir de 1 GB — tabela de preços do
   Render).
2. Definir o **mount path** — use o mesmo valor em todos os passos
   (exemplo documentado: `/data/uploads`).
3. Aba **Environment** → *Environment Variables* → criar:
   `STORAGE_DRIVER=local` e `STORAGE_PATH=<mount path do passo 2>`.
4. *Save/Deploy* (reinício do serviço).
5. Aba **Logs** → filtrar `[storage]` → confirmação exata:
   `[storage] driver=local basePath=<mount path> status=ok (sonda write/read/sha/remove)`
   **sem** a linha `AVISO: ... EFÊMERO` e **sem** `FATAL`.
6. Validação de persistência: enviar `.3105` de teste → Restart do serviço →
   baixar o mesmo → SHA-256 idêntico → repetir após um **novo deploy**.

**Critério de pronto:** passos 5–6 verdes. **Não publicar nada em produção
antes disso.**

### B2. Re-upload dos 6 pacotes `.3105` + republicação

**O que falta:** a produção está com **0 recursos** (diagnóstico M20.7);
os pacotes só existem localmente em
`artifacts/missao-16/_extract/Payload/3105.app/` (HS ALTO, HS BARRIGA,
HS PEITO, HS PESCOÇO, HS PESCOÇO-ANTENA, HS SACI).

**Próxima ação exata (somente após B1):**
1. Painel web → **Gestão de HS** → para cada um dos 6 arquivos: upload
   (o backend valida magic `3105PATCH\0` + grava SHA-256), preencher
   metadados/versão.
2. Publicar cada recurso (`POST /admin/patch/:id/publish` via painel).
3. Conferir no catálogo do app/backend: `GET /api/v1/config/published`
   contém os 6 elementos com `version` + `sha256`.

**Por que depois de B1:** sem disco persistente, o upload sobreviveria só
até o próximo deploy (arquivo perdido = `STORAGE_ERROR` no download).

---

## C. Pendente de compilação ou infraestrutura externa

### C1. Compilação iOS real + IPA do estado atual

**O que falta:** o working tree (mudanças M20–M24) **nunca foi compilado** —
não há `xcodebuild`/Swift neste Linux, não há runner self-hosted
(`gh api …/actions/runners` → 0), não há Mac remoto configurado, e os
workflows só compilam refs **pushadas** (`ios-build.yml:86` faz
`git fetch origin "+$SNAPSHOT_REF:refs/heads/snapshot"`). O artefato existente
(`m19-unsigned-001.ipa`, baixado e auditado nesta missão) é do estado
`93c4e66` **pré-M21** (contém `SwagFunctionsView`, 0 suporte a v9, 6 `.3105`
embutidos) — **não serve como evidência do estado atual**.

**Próxima ação exata (exige AUTORIZAÇÃO para commit+push — única via
possível, comprovado na Missão 23/24):**

```bash
# 0) Pré-condições: autorização do processo para commit/push nesta branch
cd /home/guest/Zrok-primeira-versão

# 1) Snapshot do working tree (inclui as correções M23 e docs)
git add -A
git commit -m "Snapshot do working tree para build iOS (homologação M24)"

# 2) Publicar a ref usada pelo workflow
git push origin build/missao-19-ipa

# 3) Disparar o build (inputs comprovados pela M19 — run 50191883147)
gh workflow run ios-build.yml \
  -f build_id=m24-unsigned-001 \
  -f snapshot_ref=build/missao-19-ipa \
  -f scheme=3105 \
  -f use_signing=false \
  -f configuration=Debug

# 4) Acompanhar e baixar
gh run watch            # (ou: gh run list --limit 1)
gh run download <RUN_ID> --name ipa --dir ./artifacts/m24
```

**Observações obrigatórias:**
- **Não há secrets de assinatura no repositório** (`gh secret list` → vazio):
  o resultado será um IPA **unsigned** (`CODE_SIGNING_ALLOWED=NO`), igual ao
  M19 — serve para **validar compilação**, não para instalar direto no
  aparelho. Instalação em dispositivo exige configurar assinatura (secrets
  ou certificados) — decisão do operador; **não improvisar**.
- Após o download: auditar o IPA com a checklist da Missão 23 (item 5 do
  `RELATORIO_MISSAO_23.md`) e comparar com as referências
  `artifacts/missao-16/missao16-main-afdbb71.ipa` e o artefato M19
  (estrutura, `Payload/3105.app`, Info.plist 2.0/8, arm64, **0 `.3105`**,
  `RemoteAppConfigSync`/`3105PATCH` presentes, `ZrokAPIUrl`).
- Alternativa sem API: push de tag `ios-build/<id>` (mesmos parâmetros via
  `builder.json`) — também exige push; **não há via que não exija publicar
  a ref**.

### C2. (Não bloqueante) Exemplo real de pacote v9 protegido por senha

Os 6 pacotes existentes são `isPasswordProtected=false` — o caminho
protegido do codec (`kdfSalt`/`kdfIterations`/`wrappedContentKey`) não tem
exemplo real para homologar. Ação: quando houver um pacote protegido real,
testá-lo com a suíte do codec; **não bloqueia** a homologação dos atuais.

---

## D. Pendente de teste em aparelho físico

**O que falta:** nenhuma execução em dispositivo/simulador aconteceu —
os testes automatizados **não** substituem isso (restrição explícita).

**Próxima ação exata (somente após C1 produzir o build):**

1. Instalar/assinar o build no aparelho (iOS ≥ 16.0) conforme a capacidade
   de assinatura resolvida em C1.
2. Executar `docs/ROTEIRO_HOMOLOGACAO_IOS.md` na ordem:
   - **Área A** (catálogo: abre/carrega/vazio/falha/atualização);
   - **Área B** (download: publicado/rede/SHA/inválido/indisponível) —
     registrar o estado alcançado (`baixado`/`validado`);
   - **Área C** (aplicação: só após validação; receipt; falha sem falso
     estado; persistência após reiniciar) — registrar `aplicado` só com
     receipt;
   - **Área D** (logs seguros, sem licenças/tokens/chaves).
3. Preencher a **Declaração de execução** do roteiro com **datas reais**.
4. Só então declarar "homologação física" — com data, versão do app
   (`2.0 (8)`) e os estados registrados por verificação.

**Critério de pronto para encerrar o projeto:** A1–D (declaração preenchida)
+ B1/B2 aplicados em produção com validação + C1 aprovado (IPA auditado,
0 `.3105`). Enquanto qualquer um dos quatro estiver aberto, a classificação
correta é **PARCIAL**.

---

## Ordem recomendada (dependências)

```
B1 (disco) ──► B2 (re-upload+publicar) ──┐
                                        ├──► D (aparelho, com roteiro)
C1 (commit/push autorizado ► build) ─────┘
```

- B1 e C2/B2 são independentes entre si, mas **B2 exige B1**.
- **D exige C1** (sem build não há o que instalar) e faz sentido após B2
  (haverá recursos publicados para baixar em produção).
- Nenhuma etapa acima foi executada nesta missão: B por ser configuração
  manual de produção (proibido alterar), C por exigir commit/push
  (proibido) e D por exigir aparelho físico.
