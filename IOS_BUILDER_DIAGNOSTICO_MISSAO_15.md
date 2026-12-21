# DIAGNÓSTICO — IOS-BUILDER (MISSÃO 15)

**Data:** 11/12/2026
**Projeto:** Zrok External (Aplicativo iOS `ThreeOneOSFive`, Backend Node.js/Prisma/PostgreSQL, Painel React/Vite)
**Ambiente:** Linux (x86_64)

---

## 1. Identificação e Procedência do ios-builder

No ambiente atual (Linux), **não existe um binário local de `ios-builder`** instalado no sistema operacional. Após varredura de comandos e ferramentas (`xcodebuild`, `xcrun`, `swiftc`, `swift` ausentes), constatou-se que a compilação e distribuição do aplicativo iOS dependem de infraestrutura externa baseada em nuvem / CI (GitHub Actions), conforme definido na raiz do repositório:

- **`builder.json`**: Configuração central do builder, definindo:
  - `project`: `"Zrok-teste"`
  - `platform`: `"ios"`
  - `github.owner`: `"Eduardoo1422"`
  - `github.repo`: `"3105"`
  - `ios.bundleIdentifier`: `"com.apple.mobile.MobileHouseArrest"`
- **`.github/workflows/ios-build.yml`**: Workflow de build em ambiente macOS (`runs-on: macos-latest`), responsável por:
  - Checkpoint do repositório e snapshot de trabalho.
  - Resolução de parâmetros de perfil (`builder.json`).
  - Configuração do Xcode (`setup-xcode@v1`), CocoaPods (`pod install`), Node.js/Expo/Flutter (conforme detecção de projeto).
  - Execução de `xcodebuild` para compilação (Debug/Release, assinado ou não assinado).
  - Geração de artefatos `.ipa` e upload.
- **`.github/workflows/ios-share.yml`**: Workflow para simulação remota (execução em simulador iOS no runner macOS com integração MobAI para testes e validação visual).

---

## 2. Como Funciona e Dependências

### 2.1 Requisitos de Hardware e Software
- **Sistema operacional obrigatório:** macOS (runner `macos-latest` no GitHub Actions ou máquina Mac local com macOS 14+). O Linux **não** suporta compilação de código nativo Swift/iOS (`.xcodeproj`, `.xcworkspace`) pois as ferramentas do SDK iOS da Apple (`CoreFoundation`, `UIKit`, `SwiftUI`, etc.) são proprietárias e exclusivas do ecosistema Apple.
- **Ferramentas:** Xcode 15+, XcodeGen (opcional para geração de projetos), CocoaPods (`pod install`), Node.js / npm / pnpm / yarn (para dependências web/backend se integradas, ou ferramentas de build JS).
- **Assinatura de Código (Signing):** Para gerar pacotes executáveis em dispositivos físicos (IPA), exige certificados de desenvolvedor Apple (Provisioning Profile e Certificate). Para testes locais sem assinatura (sideloading via AltStore/Sideloadly ou simuladores), pode rodar sem assinatura (`CODE_SIGNING_ALLOWED=NO`).

### 2.2 Formatos de Projeto Aceitos
- Projetos nativos iOS baseados em Xcode (`.xcodeproj` ou `.xcworkspace`), que é exatamente o caso do projeto `ThreeOneOSFive.xcodeproj` presente neste repositório.

---

## 3. Limitações no Ambiente Linux

1. **Impossibilidade de Compilação Local:** Comandos como `xcodebuild` ou `swiftc` não podem ser executados no Linux.
2. **Validação Estática vs. Execução:** Toda validação no Linux restringe-se a:
   - Análise estática do código Swift (`ThreeOneOSFive/`).
   - Testes unitários e de integração do backend (Node.js/Prisma/PostgreSQL) e do painel web (React/Vite).
   - Verificação de contratos JSON, schemas Zod e códigos de codificação/decodificação `.3105`.
3. **Necessidade de CI/CD para Artefatos Finais:** A geração do arquivo `.ipa` final ou `.app` compilado exige o acionamento do workflow GitHub Actions (`ios-build.yml` / `ios-share.yml`) disparado por tag (`ios-build/*` ou `ios-share/*`) ou `workflow_dispatch`.

---

## 4. Conclusão do Diagnóstico do ios-builder

O `ios-builder` do projeto não é uma ferramenta CLI local no Linux, mas sim o **sistema de build automatizado via GitHub Actions** configurado em `.github/workflows/` e parametrizado por `builder.json`. Para a conclusão absoluta do ciclo de vida em dispositivo físico, a árvore de trabalho deve ser enviada para um runner macOS ou integrada a um Mac de desenvolvimento.
