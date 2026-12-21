import Foundation
import Combine
#if canImport(UIKit)
import UIKit
#endif

enum PatchDownloadError: LocalizedError {
    case unactivated
    case invalidURL
    case networkError(Error)
    case unauthorized(String)
    case serverError(Int)
    case decodingError(Error)
    case applicationError(Error)
    /// The backend refused the download because the patch is not released
    /// (e.g. PATCH_IN_DEVELOPMENT) or the resource is not executable.
    case notAvailable(String)
    /// The downloaded bytes do not match the SHA-256 published in the
    /// catalog — transport integrity failure, package discarded.
    case integrityCheckFailed(String)

    var errorDescription: String? {
        switch self {
        case .unactivated:
            return "Aplicativo não ativado. Insira uma licença válida na aba de Ativação."
        case .invalidURL:
            return "URL de download inválida ou não configurada."
        case .networkError(let err):
            return "Erro de rede: \(err.localizedDescription)"
        case .unauthorized(let msg):
            return "Não autorizado: \(msg)"
        case .serverError(let code):
            return "Erro no servidor (código \(code))."
        case .decodingError(let err):
            return "Erro ao decodificar pacote .3105: \(err.localizedDescription)"
        case .applicationError(let err):
            return "Erro ao aplicar patch no dispositivo: \(err.localizedDescription)"
        case .notAvailable(let msg):
            return msg
        case .integrityCheckFailed(let msg):
            return msg
        }
    }
}

/// Notification posted when the license session is explicitly invalidated
/// (revoked, expired, or an invalid key). Paused licenses and device-limit
/// responses deliberately do NOT post it — the session is preserved.
extension Notification.Name {
    static let zrokLicenseInvalidated = Notification.Name("ZrokLicenseInvalidated")
}

/// Bridges remote ZROK published resource download with the original 3105 PatchPackageCodec and DevicePatchService.
class ZrokPatchDownloadManager {
    static let shared = ZrokPatchDownloadManager()

    private init() {}

    /// Helper to store active activation session credentials securely (key in Keychain). Returns true only if Keychain save succeeds.
    @discardableResult
    static func saveActivationSession(key: String) -> Bool {
        return ZrokKeychainStore.saveSecret(key)
    }

    /// Requests download of a published .3105 package, validates magic bytes ("3105PATCH\0"), decodes via PatchPackageCodec,
    /// and applies via DevicePatchService asynchronously off the main queue.
    func downloadAndApplyPatch(
        resourceID: String,
        expectedSha256: String? = nil,
        baseURL: String? = ZrokEnvironment.baseURL,
        completion: @escaping (Result<PatchTransactionReceipt, PatchDownloadError>) -> Void
    ) {
        // Require real activation credentials from Keychain
        guard let key = ZrokKeychainStore.loadSecret(), !key.isEmpty else {
            DispatchQueue.main.async { completion(.failure(.unactivated)) }
            return
        }

        // Skip the network entirely when a verified package for this exact
        // version+hash is already cached locally (Missão 14: never download
        // again a package whose version and hash are already valid). The
        // cached bytes are re-hashed before reuse; a corrupted cache entry is
        // discarded and falls through to a normal download.
        if let expected = expectedSha256?.lowercased(), !expected.isEmpty,
           let cached = loadCachedPackage(resourceID: resourceID, sha256: expected) {
            applyPackageData(cached, resourceID: resourceID, expectedSha256: expected, completion: completion)
            return
        }

        #if canImport(UIKit)
        let deviceIdentifier = UIDevice.current.identifierForVendor?.uuidString ?? {
            if let stored = UserDefaults.standard.string(forKey: "ZrokDeviceUUID") {
                return stored
            }
            let newID = UUID().uuidString
            UserDefaults.standard.set(newID, forKey: "ZrokDeviceUUID")
            return newID
        }()
        #else
        let deviceIdentifier = "simulator-device"
        #endif

        guard let resolvedBaseURL = baseURL, !resolvedBaseURL.isEmpty,
              let url = URL(string: "\(resolvedBaseURL)/client/resource/\(resourceID)/download") else {
            DispatchQueue.main.async { completion(.failure(.invalidURL)) }
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 30.0

        let payload: [String: Any] = [
            "key": key,
            "deviceIdentifier": deviceIdentifier
        ]

        guard let body = try? JSONSerialization.data(withJSONObject: payload) else {
            DispatchQueue.main.async { completion(.failure(.unauthorized("Falha ao serializar credenciais de autenticação"))) }
            return
        }
        request.httpBody = body

        // Perform async network transfer, magic bytes validation, decoding, and patch application off the main thread
        URLSession.shared.dataTask(with: request) { data, response, error in
            if let error = error {
                DispatchQueue.main.async { completion(.failure(.networkError(error))) }
                return
            }

            guard let httpResponse = response as? HTTPURLResponse, let data = data else {
                DispatchQueue.main.async { completion(.failure(.serverError(500))) }
                return
            }

            if !(200...299).contains(httpResponse.statusCode) {
                // Typed error contract (backend/src/utils/licenseErrors.ts):
                // only explicit invalidation codes may drop the local session.
                let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
                let code = json?["code"] as? String
                let message = json?["error"] as? String
                let errorStatus: PatchDownloadError
                switch code {
                case "LICENSE_PAUSED":
                    // Paused: session preserved, protected action blocked.
                    errorStatus = .unauthorized("Licença pausada. Acesso temporariamente suspenso.")
                case "DEVICE_LIMIT_REACHED":
                    // Device limit is NOT a revocation: keep the stored key
                    // and the session, only block this action.
                    errorStatus = .unauthorized(message ?? "Limite de dispositivos atingido. Remova outro dispositivo ou entre em contato.")
                case "LICENSE_REVOKED", "LICENSE_EXPIRED", "LICENSE_INVALID":
                    // Explicit invalidation — drop session, require re-activation.
                    ZrokKeychainStore.deleteSecret()
                    NotificationCenter.default.post(name: .zrokLicenseInvalidated, object: nil)
                    errorStatus = .unauthorized(message ?? "Licença inválida, expirada ou revogada. Ative novamente.")
                case "PATCH_IN_DEVELOPMENT":
                    // Operational state gate: the patch exists but is not
                    // released for execution yet (backend 409).
                    errorStatus = .notAvailable(message ?? "Patch em desenvolvimento — indisponível para execução.")
                case "STORAGE_ERROR":
                    // Backend could not serve the stored file (missing or
                    // unreadable): the patch must not look "available".
                    errorStatus = .notAvailable(message ?? "Pacote indisponível: arquivo ausente ou ilegível no servidor.")
                case "INTEGRITY_ERROR":
                    // Backend detected a SHA-256 mismatch on its own copy.
                    errorStatus = .integrityCheckFailed(message ?? "Falha de integridade do pacote no servidor (SHA-256) — download bloqueado.")
                default:
                    if httpResponse.statusCode == 404 {
                        // Resource/feature not found or disabled (Etapa 8):
                        // explicit unavailable state instead of a raw 404.
                        errorStatus = .notAvailable(message ?? "Patch não encontrado ou desativado no servidor.")
                    } else {
                        // Unknown or missing code (gateway 401/403, 429, 5xx):
                        // never delete the stored key on ambiguous failures.
                        errorStatus = .serverError(httpResponse.statusCode)
                    }
                }
                DispatchQueue.main.async { completion(.failure(errorStatus)) }
                return
            }

            // Decode + apply happen off the main thread (shared path also
            // used by the local package cache). Explicit `self.` required:
            // this closure escapes.
            self.applyPackageData(data, resourceID: resourceID, expectedSha256: expectedSha256, completion: completion)
        }.resume()
    }

    // MARK: - Local package cache (valid version+hash => no re-download)

    private func packageCacheURL(resourceID: String, sha256: String) -> URL? {
        guard let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("ZrokPatchCache", isDirectory: true) else { return nil }
        let safeId = resourceID.replacingOccurrences(of: "/", with: "_")
        let safeHash = sha256.lowercased().filter { $0.isHexDigit }
        guard !safeId.isEmpty, safeHash.count == 64 else { return nil }
        return dir.appendingPathComponent("\(safeId)-\(safeHash).3105")
    }

    private func loadCachedPackage(resourceID: String, sha256: String) -> Data? {
        guard let url = packageCacheURL(resourceID: resourceID, sha256: sha256),
              let data = try? Data(contentsOf: url) else { return nil }
        // Never reuse bytes that no longer match the expected hash.
        guard PackageDigest.sha256Hex(data) == sha256.lowercased() else {
            try? FileManager.default.removeItem(at: url)
            return nil
        }
        return data
    }

    private func storeCachedPackage(_ data: Data, resourceID: String, sha256: String) {
        guard let url = packageCacheURL(resourceID: resourceID, sha256: sha256) else { return }
        let dir = url.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? data.write(to: url, options: .atomic)
    }

    // MARK: - Shared apply path (magic bytes -> integrity -> codec -> executor)

    private func applyPackageData(
        _ data: Data,
        resourceID: String,
        expectedSha256: String?,
        completion: @escaping (Result<PatchTransactionReceipt, PatchDownloadError>) -> Void
    ) {
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                // Validate .3105 package magic bytes: exact 10 bytes "3105PATCH\0"
                let magic = Data("3105PATCH\0".utf8)
                guard data.count >= magic.count, data.prefix(magic.count) == magic else {
                    throw NSError(domain: "ZrokPatch", code: -10, userInfo: [NSLocalizedDescriptionKey: "Invalid .3105 package: header magic bytes verification failed"])
                }

                // Transport integrity (Missão 14): when the catalog published a
                // SHA-256 for this version, the bytes must match BEFORE any
                // decoding/application. On success the verified package is
                // cached for future re-application without re-downloading.
                if let expected = expectedSha256?.lowercased(), !expected.isEmpty {
                    let actual = PackageDigest.sha256Hex(data)
                    guard actual == expected else {
                        throw PatchDownloadError.integrityCheckFailed(
                            "Falha de integridade do pacote (SHA-256 divergente) — download descartado."
                        )
                    }
                    self.storeCachedPackage(data, resourceID: resourceID, sha256: expected)
                }

                // 1. Verify and decode using original 3105 PatchPackageCodec
                let decodedPackage = try PatchPackageCodec.decode(data, password: nil)

                // Execution precondition (Missão 14): on iOS 26+ writing into
                // another app's container requires the sandbox escape to be
                // active. Fail fast with a comprehensible message instead of
                // surfacing a generic targetAppUnavailable/applyFailed later.
                if KernelExploit.requiresSandboxEscape && !KernelExploit.hasSandboxAccess() {
                    throw PatchDownloadError.notAvailable(
                        "Acesso ao sandbox não está ativo neste dispositivo — ative o recurso de kernel/exploit antes de aplicar patches."
                    )
                }

                // 2. Apply patch using original 3105 DevicePatchService.
                // Executor failures are NOT decoding failures: they are mapped
                // to application errors (with explicit guidance for the
                // already-applied case) so the UI can distinguish them.
                let receipt: PatchTransactionReceipt
                do {
                    receipt = try DevicePatchService.apply(project: decodedPackage.project)
                } catch let applyErr as PatchPackageError {
                    if applyErr == .projectAlreadyApplied {
                        throw PatchDownloadError.notAvailable(
                            "Patch já aplicado neste dispositivo — restaure a versão atual antes de aplicar uma nova versão."
                        )
                    }
                    throw PatchDownloadError.applicationError(applyErr)
                }

                DispatchQueue.main.async {
                    completion(.success(receipt))
                }
            } catch let downloadErr as PatchDownloadError {
                DispatchQueue.main.async {
                    completion(.failure(downloadErr))
                }
            } catch let decodeErr as PatchPackageError {
                DispatchQueue.main.async {
                    completion(.failure(.decodingError(decodeErr)))
                }
            } catch let appErr {
                DispatchQueue.main.async {
                    completion(.failure(.applicationError(appErr)))
                }
            }
        }
    }

    /// Restores a previously applied patch using the original 3105 DevicePatchService.
    func restorePatch(receipt: PatchTransactionReceipt) -> Result<Void, PatchDownloadError> {
        do {
            try DevicePatchService.restore(receipt: receipt)
            return .success(())
        } catch {
            return .failure(.applicationError(error))
        }
    }
}
