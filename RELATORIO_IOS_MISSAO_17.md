# Relatório — iOS (Missão 17)

**Data:** 15/12/2026 · **Classificação final:** **PARCIAL** (correções locais aplicadas e
verificadas estaticamente; **não compiláveis nem instaláveis** neste ambiente).

---

## 1. Ambiente — limitação registrada

- **Não há toolchain Swift** (`swiftc`/`swift` ausentes) → mudanças iOS são **edições
  mecânicas de baixo risco**, validadas por revisão estática + grep, **não por compilação**.
- **Não há Xcode/simulador/dispositivo** → nenhum teste de tela, ativação ou sync real.
- **IPA disponível** = `artifacts/missao-16/missao16-main-afdbb71.ipa`, inspecionado no
  binário real `Payload/3105.app/3105.debug.dylib` (16,5 MB; o executável de 72K é
  launcher).

## 2. Prova binária: o IPA NÃO contém as correções locais

O dylib extraído contém a **validação antiga** ("Formato inválido. Insira ID e Secret",
`rawSecret`/`keyIdentifier` ×3) e **não** contém o prompt novo → o IPA é `afdbb71`,
**sem** as correções locais.

→ **"build aprovado ≠ build atualizado" comprovado.** Um build verde não significa que o
código atual está no IPA.

**Por que não há IPA novo:** o workflow (`.github/workflows/ios-build.yml`) compila
apenas `main` ou `snapshot_ref` **remoto** — exige `push`, que é **proibido** sem
autorização explícita. → **PENDENTE**.

## 3. Correções locais no iOS (aplicadas, não compiladas)

| Correção | Arquivo | Verificação |
|---|---|---|
| Contrato de error do download (`LICENSE_REVOKED`/`LICENSE_EXPIRED` → drop session) | `ZrokPatchDownloadManager.swift` | grep/estática |
| Revalidação no launch/foreground (`validateStoredLicense`) + por download | `App.swift` | grep/estática |
| Notificação `zrokLicenseInvalidated` descarta sessão | `App.swift` | grep/estática |
| **Identidade visual:** token central `ZrokTheme.accent = Color(hex: "#3b82f6")` | `ZrokDesign.swift` | 25 usos; **0 laranja decorativo** restante em telas Zrok |

**Decisão de identidade visual:** mantidos 6 laranjas **semânticos** (status/aviso) em
views genéricas (`WallpaperLabView`, `PatchProjectEditorView`, `OnboardingView`) +
scrim preto de `RepositoryHomeView` — **não** são decorativos. Gradiente
`LinearGradient([orange, red])` **removido** (só existia no IPA).

**Restrição respeitada:** **não** foi copiada implementação proprietária do IPA 3105;
`/home/guest/Zrok-analise-ipa-referencia/` usada só como referência arquitetural.

## 4. Catálogo dinâmico × hardcoded (achado crítico)

- **Dinâmico (OK):** tab **"Catálogo"** renderiza `ZrokPublishedTabsView` a partir de
  `/config/published`; novos patches aparecem **sem rebuild**; gatilhos: init, timer 30 s,
  `didBecomeActive`, botão "Atualizar", `onAppear`.
- **Hardcoded (QUEBRADO):** tab **"Patches"** renderiza `SwagFunctionsView` com **6
  patches fixos no código** + `.3105` **empacotados no bundle**
  (`SwagFunctionsView.swift:5-12,113-159,255-267`; `project.pbxproj:97-111`), totalmente
  independente do catálogo remoto → **viola o requisito central**.
  → **PENDENTE** (exige reestruturação + compilador + build).

## 5. NÃO COMPROVADO neste ambiente

- Compilação do código iOS corrigido.
- Instalação/ativação em dispositivo.
- Sync real, aplicação de patch, restauração, bloqueio YELLOW/RED em tela.
- Qualquer E2E de UI.

**Classificação:** **PARCIAL** — correções locais aplicadas e revisadas; validação em
dispositivo **PENDENTE** de push (autorização) + build.
