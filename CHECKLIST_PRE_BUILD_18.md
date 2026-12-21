# CHECKLIST PRE-BUILD — Missão 18 (Auditoria de Prontidão para Compilação iOS)

Itens de verificação para decidir se o app está pronto para compilar. **Nenhum item de correção foi executado** (Missão 18 é somente auditoria).

---

## 1. Preservação e estado Git

- [x] Diretório confirmado: `/home/guest/Zrok-primeira-versão/`
- [x] Branch: `fix/missao-9-licencas-e-estabilidade`
- [x] HEAD: `afdbb71c33265b4cbf65caceafdfc547e5a8a9f5` (inalterado)
- [x] Estado Git: 116 alterações (45 M + 71 ??, 0 deleções) — idêntico ao início
- [x] Backup integral em `/home/guest/Zrok-backups/missao-18-20261217/` (SHA-256 verificado)
- [x] Nada commitado/pushed; nada descartado; sem segredos expostos

## 2. Projeto Xcode

- [x] 1 target (`3105`); 73/73 Swift no Sources phase; 0 referências de arquivo quebradas
- [x] Bundle id `com.apple.mobile.MobileHouseArrest` (pbxproj + Info.plist + builder.json)
- [x] `IPHONEOS_DEPLOYMENT_TARGET = 16.0`; `SWIFT_VERSION = 5.0`
- [x] `objectVersion 56`, `compatibilityVersion "Xcode 14.0"`
- [x] Assinatura: Automatic, sem entitlements, sem team
- [x] AppIcon 1024px; UTIs para `3105` patch packages; permissões de fotos/documents; ATS sem violação flag
- [ ] **Sem scheme compartilhado** em `xcshareddata` (frágil)

## 3. Auditoria Swift (arquivos nomeados)

- [x] `App.swift` — referências a tipos/funções auxiliares conferidas (AppState, AppInfo, AppUpdateChecker, ExploitStatus, KernelExploit, ZrokEnvironment, ZrokKeychainStore, LicenseStatusResult, LicenseValidationService, ZrokLaunchValidationView, displayIdentityAttribution, ZrokTheme, AppLanguage)
- [x] `ContentView.swift` — environment `appLanguage`/`locale`, `ZrokHomeView`, `InfoView`
- [x] `ZrokKeyAuthView` — assinaturas (`ZrokRegisterUsernameView(licenseId:isAuthenticated:)`, `saveActivationSession(key:)`), contrato `license/validate`, códigos de erro tipados
- [x] `ZrokPatchDownloadManager` — magic bytes `3105PATCH\0`, SHA-256, `PatchPackageCodec.decode(data, password: nil)`, `DevicePatchService.apply/restore`, mapeamento de códigos de erro tipados, sessão Keychain preservada/regenerada corretamente
- [x] `RemoteAppConfigSyncService` — contrato `/config/published`, validação estrutural de tabs/elements, ordenação por `order`, cache, `/device/sync-status`, `Color(hex:)`
- [x] `SwagFunctionsView` — nomes de resources conferem com os arquivos em `Resources/`; `PatchPackageCodec.inspect/decode`; `DevicePatchService.latestReceipt(projectID:)`/`apply`/`restore`
- [x] `PatchTransaction` — assinaturas de apply/restore/inspectRestore/resetToAppliedState/requiredBundleIdentifiers/latestReceipt conferidas
- [x] `PatchPackageCodec` — magic em `parseEnvelope`, `decode(_:password:)`, `inspect(_:)`
- [x] `DevicePatchService` — delegação correta a `PatchTransaction` e `ContainerStore`/`PatchPathValidator`
- [x] Nenhuma referência a símbolo não declarado; nenhum tipo/duplicado; 73/73 arquivos com chaves/parênteses balanceados
- [ ] **13 Swift modificados localmente nunca compilados** (risco real de erros de compilação)

## 4. Achados não bloqueadores (observações)

- [x] `views/SettingsView.swift:6-7` — view órfã (nunca instanciada); exige EnvironmentObjects `AppState` e `ZrokFeatureManager`
- [x] `.onChange(of:)` de um parâmetro (App.swift:196; LogView.swift:62; RepositoryHomeView.swift:53,275; PatchProjectsView.swift:294,599) — API antiga (deprecated no Xcode 16+)
- [x] `#available(iOS 18.0, *)` correto em RepositoryMarketplaceView:175 e PatchProjectsView:356
- [x] `SwitchToggleStyle(tint:)` (SwagFunctionsView.swift:249) é iOS 13+ → sem problema

## 5. Integração iOS↔backend (contratos verificados)

- [x] `POST /license/validate` → `{licenseId, status, expiresAt, username, needsUsername, usernameToken}`; códigos de erro tipados
- [x] `POST /license/register-username`
- [x] `GET /config/published` → version/config/tabs/elements/theme (contract conferido; ordenação por `order`)
- [x] `POST /device/sync-status` → schema `{deviceIdentifier, platform?, appVersion?, syncedVersion, syncStatus}` validado no backend
- [x] `POST /client/resource/:id/download` com `{key, deviceIdentifier}` → pacote `.3105` com SHA-256 e magic bytes validados
- [x] URL do backend: `Info.plist` `ZrokAPIUrl` = `https://zrok-api.onrender.com/api/v1` (env/fallback igual)
- [x] Nenhum segredo em código/plist/relatórios

## 6. Limitações do ambiente

- Linux sem `xcodebuild`/`xcrun`/`swiftc`/`swift`/`flutter` → compilação **não executada**; auditoria estática apenas.
- Sem acesso a runtime (Keychain, rede, aplicação em dispositivo).

## 7. Resultado

Classificação final: **B** — não há bloqueio estrutural confirmado, mas o working tree contém 13 Swift modificados nunca compilados e itens frágeis (sem scheme compartilhado; view SettingsView órfã; onChange deprecated). Correções/validações pendentes exigem Mac e autorização.
