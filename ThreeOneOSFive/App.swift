import SwiftUI
import UIKit

@main
struct ThreeOneOSFiveApp: App {
    @StateObject private var appState = AppState()
    @StateObject private var patchDraftCoordinator = PatchDraftCoordinator()
    @StateObject private var fileOperationCoordinator = FileOperationCoordinator()
    @StateObject private var patchStore = PatchProjectStore()
    @StateObject private var repositoryStore = PackageRepositoryStore()
    @StateObject private var featureManager = ZrokFeatureManager(repository: MockFeatureRepository())
    @AppStorage(AppLanguage.storageKey) private var languageCode = AppLanguage.english.rawValue
    @State private var isAuthenticated: Bool = false
    @State private var isValidatingLicense: Bool = true
    @State private var isLicensePaused: Bool = false
    @State private var isDeviceLimitReached: Bool = false
    @State private var showAttribution = false
    @State private var updateOffer: AppUpdateChecker.Offer?
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init() {
        setupLogCapture()
        log("app: ZROK launching — iOS \(AppInfo.osVersion) (\(AppInfo.osBuild)) \(AppInfo.machineName)")
    }

    private var language: AppLanguage {
        AppLanguage(rawValue: languageCode) ?? .english
    }

    private func checkForUpdate() {
        Task {
            guard let offer = await AppUpdateChecker.check() else { return }
            await MainActor.run { updateOffer = offer }
        }
    }

    private func validateStoredLicense() async {
        guard let key = ZrokKeychainStore.loadSecret(), !key.isEmpty else {
            await MainActor.run {
                isAuthenticated = false
                isLicensePaused = false
                isDeviceLimitReached = false
                isValidatingLicense = false
            }
            return
        }

        let result = await LicenseValidationService.validateLicense(key: key)
        await MainActor.run {
            isValidatingLicense = false
            switch result {
            case .active:
                isAuthenticated = true
                isLicensePaused = false
                isDeviceLimitReached = false
                appState.detectSupport()
                checkForUpdate()
            case .paused:
                isAuthenticated = true
                isLicensePaused = true
                isDeviceLimitReached = false
                appState.detectSupport()
                checkForUpdate()
            case .deviceLimit:
                // Device limit is NOT a revocation: keep the session and the
                // stored key, but surface the block explicitly.
                isAuthenticated = true
                isLicensePaused = false
                isDeviceLimitReached = true
                appState.detectSupport()
                checkForUpdate()
            case .revoked, .expired:
                isAuthenticated = false
                isLicensePaused = false
                isDeviceLimitReached = false
            case .networkError:
                // Preserve local session on network error
                isAuthenticated = true
                isLicensePaused = false
                isDeviceLimitReached = false
                appState.detectSupport()
                checkForUpdate()
            }
        }
    }

    private func handleScenePhaseChange(_ phase: ScenePhase) {
        guard phase == .active else { return }
        if ZrokKeychainStore.loadSecret() != nil && isAuthenticated {
            Task { await validateStoredLicense() }
        } else if ZrokKeychainStore.loadSecret() != nil && !isAuthenticated && !isValidatingLicense {
            Task { await validateStoredLicense() }
        } else if isAuthenticated {
            appState.detectSupport()
        }
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                if isValidatingLicense {
                    ZrokLaunchValidationView()
                        .environment(\.appLanguage, language)
                        .environment(\.locale, language.locale)
                } else if isAuthenticated {
                    VStack(spacing: 0) {
                        if isLicensePaused {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack(spacing: 8) {
                                    Image(systemName: "pause.circle.fill")
                                        .foregroundColor(ZrokTheme.yellow)
                                    Text("License Paused")
                                        .font(.subheadline.bold())
                                        .foregroundColor(.white)
                                    Spacer()
                                }
                                Text("Your license has been temporarily paused. Access to protected features is currently suspended.")
                                    .font(.caption)
                                    .foregroundColor(ZrokTheme.secondaryText)
                            }
                            .padding(14)
                            .background(ZrokTheme.cardBackground)
                            .cornerRadius(12)
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(ZrokTheme.yellow.opacity(0.5), lineWidth: 1)
                            )
                            .padding(.horizontal)
                            .padding(.top, 8)
                        }
                        if isDeviceLimitReached {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack(spacing: 8) {
                                    Image(systemName: "exclamationmark.triangle.fill")
                                        .foregroundColor(.red)
                                    Text("Device Limit Reached")
                                        .font(.subheadline.bold())
                                        .foregroundColor(.white)
                                    Spacer()
                                }
                                Text("This license has reached its maximum number of devices. Remove another device or contact support to add this one.")
                                    .font(.caption)
                                    .foregroundColor(ZrokTheme.secondaryText)
                            }
                            .padding(14)
                            .background(ZrokTheme.cardBackground)
                            .cornerRadius(12)
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(Color.red.opacity(0.5), lineWidth: 1)
                            )
                            .padding(.horizontal)
                            .padding(.top, 8)
                        }
                        ZrokHomeView()
                            .environmentObject(appState)
                            .environmentObject(patchDraftCoordinator)
                            .environmentObject(fileOperationCoordinator)
                            .environmentObject(patchStore)
                            .environmentObject(repositoryStore)
                            .environmentObject(featureManager)
                    }
                    .environment(\.appLanguage, language)
                    .environment(\.locale, language.locale)
                } else {
                    ZrokKeyAuthView(isAuthenticated: $isAuthenticated)
                        .environment(\.appLanguage, language)
                        .environment(\.locale, language.locale)
                }
            }
            .displayIdentityAttribution(isPresented: $showAttribution, enabled: isAuthenticated)
            .sheet(isPresented: $showAttribution) {
                DisplayAttributionSheet()
            }
            .alert(item: $updateOffer) { offer in
                Alert(
                    title: Text(language.text("update.title")),
                    message: Text(language.text("update.message", offer.version)),
                    primaryButton: .default(Text(language.text("update.agree"))) {
                        UIApplication.shared.open(offer.url)
                    },
                    secondaryButton: .cancel(Text(language.text("update.dismiss"))) {
                        AppUpdateChecker.dismiss(version: offer.version)
                    }
                )
            }
            .onAppear {
                Task { await validateStoredLicense() }
                NotificationCenter.default.addObserver(forName: .zrokLicenseInvalidated, object: nil, queue: .main) { _ in
                    isAuthenticated = false
                    isLicensePaused = false
                    isDeviceLimitReached = false
                }
            }
            .onChange(of: scenePhase) { phase in
                handleScenePhaseChange(phase)
            }
            .onOpenURL { url in
                patchDraftCoordinator.presentImport(url)
            }
        }
    }
}

// MARK: - License Validation Service

enum LicenseStatusResult {
    case active
    case paused
    case revoked
    case expired
    case deviceLimit
    case networkError
}

/// Centralized license validation to avoid circular dependencies
enum LicenseValidationService {
    static func validateLicense(key: String) async -> LicenseStatusResult {
        guard let baseURL = ZrokEnvironment.baseURL,
              let url = URL(string: "\(baseURL)/license/validate") else {
            return .networkError
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 15.0

        let deviceIdentifier = UIDevice.current.identifierForVendor?.uuidString ?? "ios-client-device"

        let payload: [String: Any] = [
            "key": key,
            "deviceIdentifier": deviceIdentifier
        ]

        guard let body = try? JSONSerialization.data(withJSONObject: payload) else {
            return .networkError
        }
        request.httpBody = body

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let httpResponse = response as? HTTPURLResponse else {
                return .networkError
            }

            if (200...299).contains(httpResponse.statusCode) {
                if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let status = json["status"] as? String {
                    switch status {
                    case "ACTIVE":
                        return .active
                    case "PAUSED":
                        return .paused
                    case "REVOKED":
                        ZrokKeychainStore.deleteSecret()
                        return .revoked
                    case "EXPIRED":
                        ZrokKeychainStore.deleteSecret()
                        return .expired
                    default:
                        return .active
                    }
                }
                return .active
            } else {
                // Error contract (backend/src/utils/licenseErrors.ts):
                // the stable `code` field — never the human message — decides
                // the outcome. Only explicit invalid/revoked/expired codes
                // may drop the stored key; everything else preserves it.
                let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
                let code = json?["code"] as? String
                switch code {
                case "LICENSE_PAUSED":
                    return .paused
                case "LICENSE_REVOKED":
                    ZrokKeychainStore.deleteSecret()
                    return .revoked
                case "LICENSE_EXPIRED":
                    ZrokKeychainStore.deleteSecret()
                    return .expired
                case "DEVICE_LIMIT_REACHED":
                    return .deviceLimit
                case "LICENSE_INVALID":
                    // The stored key no longer matches the server: require
                    // a new activation with a clear message.
                    ZrokKeychainStore.deleteSecret()
                    return .revoked
                default:
                    // RATE_LIMITED, INTERNAL_ERROR, INVALID_REQUEST,
                    // LICENSE_INACTIVE, legacy bodies without a code, and
                    // any unknown code: temporary/unknown -> preserve session.
                    return .networkError
                }
            }
        } catch {
            return .networkError
        }
    }
}

// MARK: - Launch Validation View

struct ZrokLaunchValidationView: View {
    @Environment(\.appLanguage) private var language
    
    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            
            VStack(spacing: 24) {
                Spacer()
                
                // App Logo
                ZStack {
                    RoundedRectangle(cornerRadius: 24)
                        .fill(ZrokTheme.cardBackground)
                        .frame(width: 84, height: 84)
                        .overlay(
                            RoundedRectangle(cornerRadius: 24)
                                .stroke(ZrokTheme.accent, lineWidth: 1.5)
                        )
                    Image("foto-logo")
                        .resizable()
                        .scaledToFill()
                        .frame(width: 76, height: 76)
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                }
                
                VStack(spacing: 8) {
                    Text("ZROK EXTERNAL")
                        .font(.system(size: 26, weight: .bold))
                        .foregroundColor(.white)
                    Text("Validating license...")
                        .font(.system(size: 14))
                        .foregroundColor(.gray)
                }
                
                ProgressView()
                    .tint(ZrokTheme.accent)
                    .scaleEffect(1.2)
                    .padding(.top, 8)
                
                Spacer()
            }
            .frame(maxWidth: .infinity)
        }
    }
}

// MARK: - AppState (unchanged)

class AppState: ObservableObject {
    @Published var exploitStatus: ExploitStatus = .notStarted
    @Published var unsupportedMessage: String?
    @Published var kernelExploitRunning = false

    private var autoRunAttempted = false

    var kernelExploitApplicable: Bool {
        KernelExploit.isApplicable(
            major: AppInfo.versionTuple.major,
            minor: AppInfo.versionTuple.minor,
            patch: AppInfo.versionTuple.patch,
            build: AppInfo.osBuild
        )
    }

    var isSupported: Bool { unsupportedMessage == nil }

    func detectSupport() {
        let v = AppInfo.versionTuple
        let supported = ExploitSupportPolicy.isSupported(
            major: v.major,
            minor: v.minor,
            patch: v.patch,
            build: AppInfo.osBuild
        )
#if targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--simulate-access") {
            exploitStatus = .success(method: "Simulator preview")
        }
#endif

        unsupportedMessage = supported ? nil : "iOS \(AppInfo.osVersion) (\(AppInfo.osBuild))"
        if let unsupportedMessage {
            exploitStatus = .unsupported(unsupportedMessage)
            return
        }

        let applicable = KernelExploit.isApplicable(
            major: v.major,
            minor: v.minor,
            patch: v.patch,
            build: AppInfo.osBuild
        )
        guard applicable else { return }

        refreshKernelExploitStatus()
        maybeAutoRunKernelExploit()
    }

    private func maybeAutoRunKernelExploit() {
        guard !kernelExploitRunning,
              !exploitStatus.isSuccess,
              !exploitStatus.isFailed,
              !autoRunAttempted else { return }
        autoRunAttempted = true
        log("app: starting kernel exploit automatically")
        runKernelExploitIfNeeded()
    }

    private func refreshKernelExploitStatus() {
        guard !kernelExploitRunning else { return }

        if KernelExploit.requiresSandboxEscape {
            if KernelExploit.hasSandboxAccess() {
                if !exploitStatus.isSuccess {
                    exploitStatus = .success(method: "kexploit")
                    log("app: existing sandbox access is still active; skipping kernel exploit")
                }
            } else if exploitStatus.isSuccess {
                exploitStatus = .notStarted
                log("app: sandbox access is no longer active")
            }
        }
    }

    func runKernelExploitIfNeeded() {
        refreshKernelExploitStatus()
        guard !kernelExploitRunning,
              !exploitStatus.isSuccess,
              !exploitStatus.isFailed else { return }
        kernelExploitRunning = true
        exploitStatus = .notStarted
        log("app: running kernel exploit on background...")
        DispatchQueue.global(qos: .userInitiated).async {
            let ok = KernelExploit.run()
            DispatchQueue.main.async {
                self.kernelExploitRunning = false
                if ok {
                    self.exploitStatus = .success(method: "kexploit")
                    if KernelExploit.requiresSandboxEscape {
                        log("app: kernel exploit success — sandbox access verified")
                    } else {
                        log("app: kernel exploit success — kernel access active")
                    }
                } else {
                    self.exploitStatus = .failed(method: "kexploit", code: -1)
                    log("app: kernel exploit failed — relaunch the app before retrying")
                }
            }
        }
    }
}
