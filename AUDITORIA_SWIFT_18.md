# AUDITORIA SWIFT — Missão 18 (Auditoria de Prontidão para Compilação iOS)

Escopo: arquivos Swift do app iOS (`ThreeOneOSFive/`), foco nos 8 arquivos nomeados + integração com os helpers/views usados por eles. Auditoria estática (Linux, sem compilador Swift disponível).

---

## 1. Escopo e método

- **Arquivos nomeados:** `App.swift`, `ContentView.swift`, `Zrok/ZrokKeyAuthView.swift`, `Zrok/ZrokPatchDownloadManager.swift`, `Zrok/RemoteAppConfigSyncService.swift`, `Zrok/SwagFunctionsView.swift`, `helpers/PatchTransaction.swift`, `helpers/PatchPackageCodec.swift`, `helpers/DevicePatchService.swift`.
- **Arquivos de suporte integrados:** `Zrok/ZrokRegisterUsernameView.swift`, `Zrok/ZrokDesign.swift`, `Zrok/ZrokKeychainStore.swift`, `Zrok/ZrokPublishedTabsView.swift`, `Zrok/ActivationView.swift`, `helpers/KernelExploit.swift`, `helpers/SupportPolicy.swift`, `helpers/ContainerStore.swift`, `helpers/PatchProjectModels.swift`, `helpers/PatchProjectLibrary.swift`, `helpers/Utils.swift`, `helpers/Localization.swift`, `helpers/DisplayIdentityAttribution.swift`, `views/SettingsView.swift`.
- **Método:** leitura dos arquivos, verificação de declaração vs. uso de cada símbolo (tipos, funções, casos de enum, assinaturas), checagem de duplicidade de tipos e de duplicidade de nomes de funções, balanceamento de chaves/parênteses (73/73 OK), comparação de nomes Unicode de resources vs. arquivos no bundle, e cruzamento com os contratos do backend (`backend/src/routes/api.routes.ts`, `backend/src/services/license.service.ts`, `backend/src/utils/licenseErrors.ts`, `backend/src/utils/validation.ts`, `backend/src/services/data.service.ts`).

## 2. Verificação por arquivo

### 2.1 App.swift (456 linhas)

- Referências conferidas: `AppState`, `AppInfo` (`versionTuple`, `osVersion`, `osBuild`, `machineName`), `AppUpdateChecker` (`check()`, `dismiss(version:)`, `Offer` com `version`/`url`, `currentVersion`), `ExploitStatus` (`notStarted`, `success(method:)`, `failed(method:code:)`, `unsupported(String)`, `isSuccess`, `isFailed`), `ExploitSupportPolicy.isSupported(major:minor:patch:build:)`, `KernelExploit.isApplicable(major:minor:patch:build:)`, `KernelExploit.requiresSandboxEscape`, `KernelExploit.hasSandboxAccess()`, `KernelExploit.run()`, `ZrokEnvironment.baseURL`, `ZrokKeychainStore.loadSecret/deleteSecret`, `LicenseStatusResult`/`LicenseValidationService`, `ZrokLaunchValidationView`, `displayIdentityAttribution(isPresented:enabled:)` (extensão em `helpers/DisplayIdentityAttribution.swift:109`), `DisplayAttributionSheet`, `ZrokTheme` (`accent`, `yellow`), `AppLanguage` (`english`, `locale`, `storageKey`, `text(_:)`/`text(_:_:)`), `ExploitStatus` `.unsupported(unsupportedMessage)`.
- `LicenseValidationService.validateLicense(key:)` mapeia corretamente os códigos de erro tipados do backend: `LICENSE_PAUSED` → `.paused` (sessão preservada), `DEVICE_LIMIT_REACHED` → `.deviceLimit` (preservada), `LICENSE_REVOKED`/`LICENSE_EXPIRED`/`LICENSE_INVALID` → apagam a chave (`ZrokKeychainStore.deleteSecret()`) e retornam `.revoked`/`.expired`.
- Observação: `detectSupport()` (linha ~372) retorna cedo quando `unsupportedMessage != nil`; caso contrário checa `KernelExploit.isApplicable` antes de marcar exploração como aplicável.
- `.alert(item: $updateOffer)` OK (`Offer: Identifiable` com `version`/`url`).

### 2.2 ContentView.swift (61 linhas)

- `@Environment(\.appLanguage)` e `@Environment(\.horizontalSizeClass)` satisfatórios (definidos em `App.swift` e `helpers/Localization.swift`).
- `ZrokHomeView()`, `InfoView()` existem (`Zrok/ActivationView.swift:3`, `Zrok/InfoView.swift:3`).

### 2.3 ZrokKeyAuthView.swift (258 linhas)

- `ZrokRegisterUsernameView(licenseId:isAuthenticated:)` conferido (`licenseId: String`, `@Binding var isAuthenticated: Bool`).
- `ZrokPatchDownloadManager.saveActivationSession(key:)` existe (retorna Bool).
- `ZrokEnvironment.baseURL` (`String?`) OK.
- `Color(hex:)` (extensão em `Zrok/RemoteAppConfigSyncService.swift:37`) e asset `foto-logo` (`Assets.xcassets/foto-logo.imageset`) existem.
- Contrato `license/validate` tratado: status `ACTIVE/PAUSED/REVOKED/EXPIRED`, `needsUsername`/`usernameToken`/`licenseId`; códigos de erro tipados mapeados para mensagens; transmissão `key` (uppercased) + `deviceIdentifier`.
- `Task {}` + `await URLSession.shared.data(for:)`; mutações de estado via `await MainActor.run` (evita erro de isolamento em modo Swift 5).

### 2.4 ZrokPatchDownloadManager.swift (306 linhas)

- `PatchDownloadError` (enum, LocalizedError) com casos: `unactivated`, `invalidURL`, `networkError`, `unauthorized`, `serverError`, `decodingError`, `applicationError`, `notAvailable`, `integrityCheckFailed`.
- `extension Notification.Name { static let zrokLicenseInvalidated }` consistente com o uso em App.swift e no download manager.
- `saveActivationSession(key:)`, `downloadAndApplyPatch(resourceID:expectedSha256:baseURL:completion:)`.
- Fluxo: guarda de chave no Keychain (`ZrokKeychainStore.loadSecret`) → cache local por `resourceID`+`sha256` (`loadCachedPackage`/`storeCachedPackage`, re-hash antes de reusar) → `POST /client/resource/{id}/download` com `{key, deviceIdentifier}` → em caso de erro não-2xx, mapeamento por `code`: `LICENSE_PAUSED`/`DEVICE_LIMIT_REACHED` preservam sessão; `LICENSE_REVOKED`/`LICENSE_EXPIRED`/`LICENSE_INVALID` apagam a chave e postam `.zrokLicenseInvalidated`; `PATCH_IN_DEVELOPMENT`, `STORAGE_ERROR` → `.notAvailable`; `INTEGRITY_ERROR` → `.integrityCheckFailed`; 404 → `.notAvailable`; demais → `.serverError(status)`.
- Caminho compartilhado `applyPackageData`: valida magic bytes `Data("3105PATCH\0".utf8)` (linha ~230), valida SHA-256 quando `expectedSha256` informado, `PatchPackageCodec.decode(data, password: nil)`, gate `KernelExploit.requiresSandboxEscape && !KernelExploit.hasSandboxAccess()`, depois `DevicePatchService.apply(project: decodedPackage.project)`.
- `restorePatch(receipt:)` usa `DevicePatchService.restore(receipt:)` (allowChangedTargets default false).
- Assinatura conferida: `PatchPackageCodec.decode(_ data: Data, password: String?) throws -> DecodedPatchPackage`; `DecodedPatchPackage.project: PatchProject`.

### 2.5 RemoteAppConfigSyncService.swift (344 linhas)

- `ZrokEnvironment.baseURL` respeita Info.plist (`ZrokAPIUrl`), env (`ZROK_API_URL`) e fallback `developmentBaseURL`.
- `fetchPublishedConfig(manual:)` valida resposta: `version` (Int), `config`, `tabs` (array de dicts), `theme` (dict); valida estrutura de cada tab/elemento (`id`, `name`, `type`, `enabled`, `order`) via `validateCatalogStructure`; rejeita resposta inválida sem substituir cache válido.
- `sortedTabsByOrder`/`applyConfiguration` ordenam tabs e elementos por `order` (fallback 0; empate por id).
- Chaves de theme conferem com `DEFAULT_APP_CONFIG` do backend (`background`, `cardBackground`, `textColor`, `secondaryText`, `buttonColor`, `accentColor`, `borderColor`).
- `reportSyncStatus` envia `/device/sync-status` com schema validado no backend.
- `init(baseURL:deviceIdentifier:)` e `deinit { pollTimer?.cancel() }`; Timer de 30s + observer de `UIApplication.didBecomeActiveNotification`.
- Extensão `Color(hex:fallback:)` existe com assinatura compatível com os usos.

### 2.6 SwagFunctionsView.swift (343 linhas)

- `functionRow(icon:title:subtitle:key:resourceName:)` — chamadas conferem (arg order: icon, title, subtitle, key, resourceName).
- Nomes de resource conferem exatamente com os arquivos em `ThreeOneOSFive/Resources/` (literais do source e nomes do disco são idênticos, incluindo a grafia "PESCÇO").
- `syncPersistedStates()`/`activatePatch`/`restorePatch` usam `Bundle.main.url(forResource: resourceName, withExtension: "3105")`, magic bytes, `PatchPackageCodec.decode(data, password: nil)`, `DevicePatchService.latestReceipt(projectID:)`, `DevicePatchService.apply(project:)`, `DevicePatchService.restore(receipt:)`.
- `Toggle("", isOn:)` e `.toggleStyle(SwitchToggleStyle(tint:))` — `SwitchToggleStyle` é iOS 13+, sem problema.
- `@EnvironmentObject var featureManager: ZrokFeatureManager` (injetado em App.swift sobre `ZrokHomeView`).

### 2.7 helpers/PatchTransaction.swift (1045 linhas)

- Assinaturas conferidas: `apply(project:backupRoot:containerResolver:beforeWrite:fileManager:)`, `inspectRestore(receipt:containerResolver:fileManager:)`, `restore(receipt:containerResolver:allowChangedTargets:beforeWrite:fileManager:)`, `resetToAppliedState(receipt:fallbackProject:containerResolver:beforeWrite:fileManager:)`, `latestReceipt(projectID:backupRoot:fileManager:)`, `appliedTargetKeys(backupRoot:excludingProjectID:fileManager:)`, `requiredBundleIdentifiers(for:)`.
- `PatchTransactionReceipt` (id, projectID, journalURL) e `PatchRestoreInspection` (changedTargets) existem.
- Nenhum nome de função duplicado no arquivo; chaves/parênteses balanceados.

### 2.8 helpers/PatchPackageCodec.swift (496 linhas)

- Magic: `private static let magic = Data("3105PATCH\0".utf8)` (linha 7); `parseEnvelope` exige prefixo igual (linha 369-374) senão `PatchPackageError.unsupportedFormat`.
- `decode(_ data: Data, password: String?) throws -> DecodedPatchPackage` (linha 138); `inspect(_ data: Data) throws -> PatchPackageSummary` (linha 128).
- Erros: `PatchPackageError` (em `helpers/PatchProjectModels.swift:171`) com casos `unsupportedFormat`, `unsupportedVersion`, `invalidPasswordOrCorruptedPackage`, `invalidBundleIdentifier`, `unsafeTargetPath`, `sizeLimitExceeded`, `duplicateTarget`, `invalidProject`, `keychainFailed`, `targetAppUnavailable`, `symbolicLinkUnsupported`, `targetOccupied`, `projectAlreadyApplied`, `restoreTargetsChanged`, `restoreFailed`, `resetFailed` — todas referenciadas por código existem.

### 2.9 helpers/DevicePatchService.swift (97 linhas)

- Delega a `PatchTransaction` com `containerResolver` baseado em `ContainerStore.resolveAppContainerPath(bundleID:)` + `ContainerStore.isApplicationContainerPath(path)` e `PatchPathValidator.canonicalFileURL`.
- Assinaturas: `apply(project:)`, `inspectRestore(receipt:)`, `restore(receipt:allowChangedTargets:)`, `resetToAppliedState(receipt:project:)`, `latestReceipt(projectID:)`.

### 2.10 Demais arquivos de suporte (verificação pontual)

- `Zrok/ZrokKeychainStore.swift`: `loadSecret()`, `saveSecret(_:)`, `deleteSecret()` existem.
- `Zrok/ZrokPublishedTabsView.swift`: recebe `syncService: RemoteAppConfigSyncService` (conferido em `ActivationView.swift:25`).
- `Zrok/ZrokFeatureRow(feature:)`: memberwise init OK (`let feature: Feature`).
- `Feature` (Zrok/ZrokFeature.swift:46) tem `id, name, description, iconName, state, version, updatedAt, order` — usos conferem.
- `KernelExploit` (helpers/KernelExploit.swift): `requiresSandboxEscape`, `isApplicable(major:minor:patch:build:)`, `hasSandboxAccess()`, `run() -> Bool` — usos conferem.
- `ExploitStatus` e `ExploitSupportPolicy` conferidos (seções 2.1).

## 3. Achados transversais

| # | Local | Tipo | Resumo |
|---|---|---|---|
| T1 | `views/SettingsView.swift:6-7` | Fragilidade | View órfã (nunca instanciada); exige EnvironmentObjects `AppState` e `ZrokFeatureManager` |
| T2 | `App.swift:196`, `views/LogView.swift:62`, `views/RepositoryHomeView.swift:53`, `views/RepositoryHomeView.swift:275`, `views/PatchProjectsView.swift:294`, `views/PatchProjectsView.swift:599` | Deprecação | `.onChange(of:)` de um parâmetro (API antiga; warning no Xcode 16+) |
| T3 | `views/RepositoryMarketplaceView.swift:175`, `views/PatchProjectsView.swift:356` | OK | `#available(iOS 18.0, *)` usado corretamente dentro de `if #available` |
| T4 | Projeto | Fragilidade | Sem scheme compartilhado (`xcshareddata` ausente) |
| T5 | 13 arquivos Swift modificados | Risco | Nunca compilados (working tree não buildado) |
| T6 | — | OK | Nenhuma referência a símbolo não declarado; nenhum tipo duplicado; nenhum nome de função duplicado; 73/73 arquivos com chaves/parênteses balanceados |

## 4. Conclusão da auditoria Swift

Nenhum erro de compilação **confirmado** foi encontrado nos arquivos auditados (assinaturas, tipos, casos de enum e nomes de resources conferem). As verificações de runtime (Keychain, rede, aplicação de patches em dispositivo) não puderam ser executadas (Linux). Os riscos residuais estão no fato de os 13 arquivos modificados nunca terem sido compilados e na ausência de scheme compartilhado.
