# AUDITORIA DOS RECURSOS HARDCODED (Missão 17.2) — Etapa 1

**Data:** 16/12/2026 · **Alvo:** `ThreeOneOSFive/Zrok/SwagFunctionsView.swift` (aba "Patches")

**Convenção:** iOS = `/home/guest/Zrok-primeira-versão/ThreeOneOSFive/`

---

## 1. Contexto

A aba "Patches" é renderizada por `SwagFunctionsView`, que lista **seis** recursos hardcoded com `key`/`title`/`subtitle` literais e carrega cada pacote `.3105` do bundle (`Bundle.main`). Os seis pacotes existem em `ThreeOneOSFive/Resources/` e estão empacotados no IPA (`project.pbxproj:97-102,467-472`). Nenhum deles existe no backend (verificação: nenhum `packageID` dos seis entre as features/resources do banco local).

Documentos que mencionam "Holograma" e "Referência" **não correspondem** a recursos reais.

---

## 2. Tabela de auditoria dos seis recursos

| # | key | Nome apresentado | Subtítulo (funcionalidade) | packageID | Arquivo `.3105` |
|---|---|---|---|---|---|
| 1 | `hs_alto` | HS ALTO | "HS Acima da Cabeça do Inimigo." | `14D90FDD-5C72-4975-BCF2-71108C395558` | `HS ALTO.3105` |
| 2 | `hs_pescoco` | HS PESCOÇO | "HS Apenas no Pescoço do Inimigo." | `4098302A-AA32-400F-81A1-DFC372119C5E` | `HS PESCOÇO.3105` |
| 3 | `hs_peito` | HS PEITO | "HS no Peito do Inimigo." | `468CD69E-972B-4384-9C7F-375EF4CFB173` | `HS PEITO.3105` |
| 4 | `hs_barriga` | HS BARRIGA | "HS na Barriga do Inimigo." | `22CE8069-92E8-43C6-8813-FC5C9D9D39B5` | `HS BARRIGA.3105` |
| 5 | `hs_pescoco_antena` | HS PESCOÇO + ANTENA | "HS no Pescoço com Antena Ativa." | `E305F5E5-AEE2-4D46-BA24-8890EB5263A9` | `HS PESCOÇO-ANTENA.3105` |
| 6 | `hs_saci` | HS SACI | "HS Movimento Saci do Inimigo." | `413A8C12-77EF-4DD7-940D-FCE42138E357` | `HS SACI.3105` |

---

## 3. Detalhe por recurso

### R1 — `hs_alto`
- **Identificador:** `hs_alto` · **Nome:** HS ALTO · **Categoria:** hardcoded (seção "FUNÇÕES DE PATCHES" dentro de `SwagFunctionsView`, sem categoria).
- **Funcionalidade:** patch de head acima da cabeça do inimigo.
- **Arquivos:** `ThreeOneOSFive/Resources/HS ALTO.3105`.
- **Caminho de aplicação:** toggle em `functionRow` → `activatePatch(key:resourceName:)` (`SwagFunctionsView.swift:255`) → carrega do bundle → `PatchPackageCodec.decode(data, password: nil)` → `DevicePatchService.apply(project:)`. Restauração via `restorePatch` → `DevicePatchService.restore(receipt:)`.
- **Dependências internas:** `Bundle.main.url(forResource:withExtension:)`, `PatchPackageCodec`, `DevicePatchService`, `PatchTransactionReceipt`.
- **Arquivos `.3105`:** sim.
- **Lógica nativa:** sim (transação `PatchTransaction` com journal/SHA de backup).

### R2 — `hs_pescoco`
- Idêntico ao R1: "HS Apenas no Pescoço do Inimigo.", arquivo `HS PESCOÇO.3105`, packageID `4098302A-AA32-400F-81A1-DFC372119C5E`.

### R3 — `hs_peito`
- Idêntico: "HS no Peito do Inimigo.", arquivo `HS PEITO.3105`, packageID `468CD69E-972B-4384-9C7F-375EF4CFB173`.

### R4 — `hs_barriga`
- Idêntico: "HS na Barriga do Inimigo.", arquivo `HS BARRIGA.3105`, packageID `22CE8069-92E8-43C6-8813-FC5C9D9D39B5`.

### R5 — `hs_pescoco_antena`
- Idêntico: "HS no Pescoço com Antena Ativa.", arquivo `HS PESCOÇO-ANTENA.3105`, packageID `E305F5E5-AEE2-4D46-BA24-8890EB5263A9`.

### R6 — `hs_saci`
- Idêntico: "HS Movimento Saci do Inimigo.", arquivo `HS SACI.3105`, packageID `413A8C12-77EF-4DD7-940D-FCE42138E357`.

---

## 4. Classificação de cada recurso

| # | Classificação | Justificativa |
|---|---|---|
| 1–6 | **C. Recurso que não pode ser migrado sem uma implementação adicional** | (1) Os pacotes **não existem no backend** (nenhum `packageID` entre as features/resources; não há registros para criar elementos). (2) O conteúdo das regras (target bundle, relative paths, actions) está **criptografado** no envelope (`isPasswordProtected: false`, mas o payload exige a chave de descriptografia); sem decodificação é impossível extrair nome/descrição/alvo para representar no catálogo. (3) Cada recurso tem lógica de aplicação nativa (`DevicePatchService.apply/restore`), não apenas download de arquivo. |

Observação: "Holograma" e "Referência" citados em documentos antigos **não correspondem a recursos** — não há arquivos nem chaves para eles.

---

## 5. O que já foi implementado para reduzir a duplicação

- A aba "Catálogo" (`ZrokPublishedTabsView`) já consome `/config/published` e aplica patches via `ZrokPatchDownloadManager` com SHA verificada.
- A aba "Patches" (hardcoded) foi preservada **sem alterações** (não foi apagada).
- O tratamento de patch aplicado + removido do catálogo foi implementado (Missão 17.1).

## 6. Conclusão da Etapa 1

Nenhum recurso foi removido. Todos os seis permanecem funcionais via `SwagFunctionsView`. Migração integral exige, no mínimo: (a) publicação no backend de cada pacote (requisito de criação de feature/resource no painel), e (b) decodificação dos pacotes para extrair metadados. Ambas dependem de trabalho de produto/engenharia além do alcance desta missão sem toolchain iOS.

**Classificação geral da Etapa 1: CONCLUÍDO (auditoria) / PENDENTE (migração dos 6).**
