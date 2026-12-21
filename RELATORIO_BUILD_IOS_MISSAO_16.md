# RELATÓRIO DE BUILD iOS — MISSÃO 16 (Atualizado na Continuidade)

**Data:** 11/12/2026  
**Projeto:** Zrok External (`ThreeOneOSFive`)  
**Ambiente de Desenvolvimento:** Debian Linux x86_64  
**Infraestrutura de Build:** GitHub Actions (`macos-latest`) via `builder.json` e workflows dedicados.  

---

## 1. Arquitetura e Configuração do Build iOS

### 1.1 Identificação do Projeto
- **Nome do Projeto Xcode:** `ThreeOneOSFive.xcodeproj`
- **Bundle Identifier:** `com.apple.mobile.MobileHouseArrest` (configurado em `builder.json`, `Info.plist` e projeto Xcode).
- **Nome Exibido:** `Zrok External`.
- **Plataforma:** iOS (Swift / SwiftUI).
- **Deployment Target:** iOS 16.0 (conforme `project.pbxproj` e código).

### 1.2 Workflows de CI (GitHub Actions)
O repositório possui automações avançadas para build e distribuição em ambientes macOS:

1. **`.github/workflows/ios-build.yml`** (1.341 linhas):
   - Executado em `macos-latest` (atualmente `macos-26-arm64` com Xcode 26.6).
   - Lê parâmetros de `builder.json` (perfil, distribution, configuration, scheme) ou inputs `workflow_dispatch`.
   - Suporta snapshot via `snapshot_ref` (ref Git pushada pelo CLI) ou tag `ios-build/*`.
   - Executa `xcodebuild` para compilação (Debug/Release, assinado ou não assinado para sideloading).
   - Instala certificados/provisioning profiles via secrets (`IOS_CERTIFICATE_*`, `IOS_PROVISIONING_PROFILE_*`) quando `use_signing=true`.
   - Gera IPA assinado (via `xcodebuild -exportArchive`) ou não assinado (zip manual do `.app`).
   - Publica artefato `.ipa` com retenção de 7 dias.
   - Cache de DerivedData, Pods, node_modules.

2. **`.github/workflows/ios-share.yml`** (692 linhas):
   - Build para simulador + compartilhamento via MobAI.
   - **Não está presente no branch remoto `main`** — existe apenas localmente.
   - Requer `MOBAI_API_KEY` secret.
   - Nunca assina (simulator builds são unsigned).

3. **`builder.json`** (raiz do repo):
   ```json
   {
     "project": "Zrok-teste",
     "platform": "ios",
     "github": { "owner": "Eduardoo1422", "repo": "3105" },
     "ios": { "bundleId": "com.apple.mobile.MobileHouseArrest" }
   }
   ```
   - Não define `defaultProfile`, `profiles`, `ios.path`, `ios.scheme`, `ios.signing`, `ios.configuration` — usa defaults do workflow.

---

## 2. Diagnóstico de Execução Real (Run 48781049385)

### 2.1 Parâmetros da Execução
| Parâmetro | Valor |
|---|---|
| **Run ID** | 48781049385 |
| **Workflow** | `ios-build.yml` |
| **Trigger** | `workflow_dispatch` |
| **Branch base** | `main` (checkout) |
| **Snapshot ref** | `refs/ios-builder/jobs/79b1169d` (commit `afa9319`) |
| **Build ID** | `79b1169d` |
| **Runner** | `macos-26-arm64` (Xcode 26.6, iOS SDK 26.5) |
| **ios_path** | `.` (raiz do repo) |
| **Scheme** | `3105` (auto-detectado) |
| **Configuration** | `Debug` |
| **use_signing** | `false` (unsigned build para sideloading) |
| **Project type** | `native` (detectado) |

### 2.2 Falha na Etapa `Build IPA`
**Exit code:** 65  
**Erro:** `** BUILD FAILED **`  
**Causa raiz:** Erros de compilação Swift no código-fonte (não configuração, dependências, assinatura ou ambiente).

#### Erros Identificados:
1. **`ThreeOneOSFive/App.swift:378:22` e `:396:22`**
   ```
   error: value of tuple type '(major: Int, minor: Int, patch: Int)' has no member 'build'
           build: v.build
                  ~ ^~~~~
   ```
   - O código chamava `ExploitSupportPolicy.isSupported(major:, minor:, patch:, build:)` e `KernelExploit.isApplicable(major:, minor:, patch:, build:)` passando `v.build` onde `v = AppInfo.versionTuple` (tupla de 3 elementos).
   - `AppInfo.versionTuple` retorna `(major: Int, minor: Int, patch: Int)` — **não tem campo `build`**.
   - `AppInfo.osBuild` retorna `String` (kernel version via `sysctlbyname`) — **é o valor correto**.

2. **`ThreeOneOSFive/views/SettingsView.swift:108:24`**
   ```
   error: missing argument label 'content:' in call
   error: cannot convert value of type 'String' to expected argument type '() -> Content'
   ```
   - Sintaxe `Section(language.text("settings.license")) { ... } footer: { ... }` incorreta.
   - `Section` com `footer` requer parâmetros nomeados: `header:`, `footer:`, `content:`.

### 2.3 Correções Aplicadas Localmente
| Arquivo | Linha | Antes | Depois |
|---|---|---|---|
| `App.swift` | 378 | `build: v.build` | `build: AppInfo.osBuild` |
| `App.swift` | 396 | `build: v.build` | `build: AppInfo.osBuild` |
| `SettingsView.swift` | 108-121 | `Section(text) { ... } footer: { ... }` | `Section(header: Text(text), footer: Text(...), content: { ... })` |

### 2.4 Execuções Anteriores
| Run ID | Data | Status | Observação |
|---|---|---|---|
| 42660339699 | 2026-11-09 | ✅ Sucesso | IPA não assinado gerado; artefatos expirados (retenção 7d) |
| 42944731753 | 2026-11-11 | ✅ Sucesso | IPA não assinado gerado; artefatos expirados |
| 43138774342 | 2026-11-12 | ✅ Sucesso | IPA não assinado gerado; artefatos expirados |
| 48781049385 | 2026-12-11 | ❌ Falha | Erros Swift (corrigidos localmente) |
| 49107141383 | 2026-12-13 | ✅ Sucesso | Build `Debug` não assinado; IPA gerado (4.404.948 bytes), baixado e inspecionado |

---

## 3. Verificações e Conformidade (Atualizado)

| Verificação | Status | Detalhes |
|---|---|---|
| Projeto Xcode (`.xcodeproj`) | **Aprovado** | Estrutura íntegra, schemes compatíveis (`3105` compartilhado). |
| Bundle Identifier | **Aprovado** | `com.apple.mobile.MobileHouseArrest` padronizado em `builder.json`, `Info.plist`, `project.pbxproj`. |
| Workflows GitHub Actions | **Aprovado** | `ios-build.yml` validado e funcional em `macos-latest`; `ios-share.yml` existe localmente mas **não no remote**. |
| Assinatura / Sideloading | **Parcial / Documentado** | Suporte a builds não assinados para sideloading (AltStore/Sideloadly) ou assinados via secrets. Secrets não configurados no repo (necessário para builds assinados). |
| Compilação Local no Linux | **Não Aplicável** | Requer runner macOS por restrição do ecosistema Apple. |
| **Compilação no CI (macOS)** | **APROVADO** | Run **49107141383** (13/12/2026) compilou com sucesso em 2m24s (Xcode 26.6.0, macOS 26 arm64); o run auditado 48781049385 falhou por erros corrigidos. |
| `ios-share.yml` no remote | **PENDENTE** | Arquivo existe localmente; precisa push para estar disponível no GitHub Actions. |

---

## 4. Próximos Passos (Estado Atual)

O build do código **commitado** já foi concluído com sucesso (run 49107141383, 13/12/2026), sem necessidade de push — o `main` em `afdbb71` já continha as correções corretas.

Pendente apenas para as **alterações locais não commitadas** (31 arquivos + `ios-share.yml`):

1. **Autorização para push** das correções locais (branch sugerida: `fix/missao-9-licencas-e-estabilidade` ou branch temporária).
2. **Disparar `ios-build.yml`** via `workflow_dispatch` com `snapshot_ref` apontando para as alterações.
3. **Aguardar conclusão** (~2-4 min) e **baixar artefato IPA** para inspeção (ver seção 5).

---

## 5. Checklist de Inspeção do IPA — Executado (13/12/2026, run 49107141383)

Artefato: `artifacts/missao-16/missao16-main-afdbb71.ipa` (4.404.948 bytes)

- [x] IPA é ZIP válido (`unzip -t` → sem erros)
- [x] Existe `Payload/*.app` → `Payload/3105.app/`
- [x] `Info.plist` legível (`plistlib`)
- [x] Bundle ID = `com.apple.mobile.MobileHouseArrest`
- [x] Versão = 2.0, Build = 8, `MinimumOSVersion` = 16.0
- [x] Executável Mach-O existe e é `arm64` (64-bit, flags NOUNDEFS|DYLDLINK|TWOLEVEL|PIE)
- [x] Frameworks e recursos presentes (`Assets.car`, 6 assets `.3105`, 3 localizações, ícones, `PkgInfo` — 17 arquivos)
- [x] Assinatura — **NÃO APLICÁVEL** (build unsigned intencional; `ldid -e` confirma ausência de assinatura)
- [x] Entitlements — **NÃO APLICÁVEL** (sem assinatura embutida)
- [x] SHA-256 registrado: `e1fb3f29bcbfd6e2a01755da52f5a09b8fb8ba8a29798d7a9eeca4711f0bc363`

---

## 6. Conclusão da Infraestrutura de Build iOS

A infraestrutura de build do iOS está **estruturada de forma robusta e padronizada via CI/CD**, garantindo que qualquer snapshot do projeto possa ser compilado de forma limpa em ambiente macOS. 

**Gap identificado e resolvido:** O código-fonte do working tree local continha erros de compilação Swift que impediram o build no run auditado (48781049385). As correções são mínimas e localizadas (`App.swift`, `SettingsView.swift`). O código **commitado** em `afdbb71` já estava correto — por isso o run **49107141383 (13/12/2026) compilou com sucesso** (2m24s) e gerou um IPA válido, confirmado por inspeção local (seção 5). O build das alterações locais não commitadas continua pendente de push autorizado.