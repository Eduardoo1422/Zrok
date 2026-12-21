import SwiftUI
import UIKit

struct ZrokKeyAuthView: View {
    @Binding var isAuthenticated: Bool
    @State private var keyInput: String = ""
    @State private var isLoading: Bool = false
    @State private var errorMessage: String? = nil
    @State private var showRegisterUsername: Bool = false

    var body: some View {
        ZStack {
            Color(hex: "#0b0f19").ignoresSafeArea()

            ScrollView {
                VStack(spacing: 28) {
                    Spacer().frame(height: 50)

                    // App Logo / Brand Icon
                    ZStack {
                        RoundedRectangle(cornerRadius: 24)
                            .fill(Color(hex: "#131c31"))
                            .frame(width: 84, height: 84)
                            .overlay(
                                RoundedRectangle(cornerRadius: 24)
                                    .stroke(Color(hex: "#3b82f6"), lineWidth: 1.5)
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
                            .foregroundColor(Color(hex: "#f8fafc"))
                        Text("Authentication Required")
                            .font(.system(size: 14))
                            .foregroundColor(Color(hex: "#94a3b8"))
                    }

                    // Key Input Card
                    VStack(alignment: .leading, spacing: 14) {
                        Text("Enter your key")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(Color(hex: "#3b82f6"))

                        TextField("", text: $keyInput, prompt: Text("Enter your key (e.g. ZROK-XXXX-YYYYY)").foregroundColor(Color(hex: "#64748b")))
                            .textFieldStyle(.plain)
                            .padding(14)
                            .background(Color(hex: "#0f172a"))
                            .cornerRadius(12)
                            .foregroundColor(Color(hex: "#f8fafc"))
                            .font(.system(size: 15))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(errorMessage != nil ? Color.red : Color(hex: "#3b82f6").opacity(0.5), lineWidth: 1)
                            )
                            .autocapitalization(.none)
                            .disableAutocorrection(true)

                        if let errorMessage = errorMessage {
                            Text(errorMessage)
                                .font(.system(size: 13))
                                .foregroundColor(.red)
                                .padding(.horizontal, 4)
                        }

                        Button(action: validateKey) {
                            HStack {
                                Spacer()
                                if isLoading {
                                    ProgressView()
                                        .tint(.white)
                                } else {
                                    Text("Activate")
                                        .font(.system(size: 16, weight: .bold))
                                        .foregroundColor(.white)
                                }
                                Spacer()
                            }
                            .padding(.vertical, 14)
                            .background(Color(hex: "#3b82f6"))
                            .cornerRadius(12)
                        }
                        .disabled(isLoading || keyInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        .opacity((isLoading || keyInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) ? 0.6 : 1.0)
                    }
                    .padding(24)
                    .background(Color(hex: "#131c31"))
                    .cornerRadius(20)
                    .overlay(
                        RoundedRectangle(cornerRadius: 20)
                            .stroke(Color(hex: "#1e293b"), lineWidth: 1)
                    )
                    .padding(.horizontal, 20)

                    Spacer()
                }
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .sheet(isPresented: $showRegisterUsername) {
                ZrokRegisterUsernameView(
                    licenseId: UserDefaults.standard.string(forKey: "ZrokLicenseId") ?? "",
                    isAuthenticated: $isAuthenticated
                )
            }
        }
    }

    private func validateKey() {
        let trimmed = keyInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        isLoading = true
        errorMessage = nil

        let key = trimmed.uppercased()

        Task {
            guard let baseURL = ZrokEnvironment.baseURL,
                  let url = URL(string: "\(baseURL)/license/validate") else {
                await MainActor.run {
                    isLoading = false
                    errorMessage = "Backend connection URL not configured."
                }
                return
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
                await MainActor.run {
                    isLoading = false
                    errorMessage = "Failed to serialize activation request."
                }
                return
            }
            request.httpBody = body

            do {
                let (data, response) = try await URLSession.shared.data(for: request)
                guard let httpResponse = response as? HTTPURLResponse else {
                    await MainActor.run {
                        isLoading = false
                        errorMessage = "Invalid server response."
                    }
                    return
                }

                if (200...299).contains(httpResponse.statusCode) {
                    if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                       let status = json["status"] as? String {
                        if status == "PAUSED" {
                            await MainActor.run {
                                isLoading = false
                                errorMessage = "License paused. Access is temporarily suspended."
                            }
                            return
                        }
                        if status == "REVOKED" {
                            await MainActor.run {
                                isLoading = false
                                errorMessage = "License revoked. Please enter a valid key."
                            }
                            return
                        }
                        if status == "EXPIRED" {
                            await MainActor.run {
                                isLoading = false
                                errorMessage = "License expired. Please renew your key."
                            }
                            return
                        }
                        if status == "ACTIVE" {
                            let needsUsername = json["needsUsername"] as? Bool ?? false
                            if needsUsername, let token = json["usernameToken"] as? String, let licenseId = json["licenseId"] as? String {
                                UserDefaults.standard.set(token, forKey: "ZrokUsernameToken")
                                UserDefaults.standard.set(licenseId, forKey: "ZrokLicenseId")
                            }
                            let saved = ZrokPatchDownloadManager.saveActivationSession(key: key)
                            await MainActor.run {
                                isLoading = false
                                if saved {
                                    if needsUsername {
                                        showRegisterUsername = true
                                    } else {
                                        isAuthenticated = true
                                    }
                                } else {
                                    errorMessage = "Failed to securely save credentials to Keychain."
                                }
                            }
                            return
                        }
                    }
                    await MainActor.run {
                        isLoading = false
                        errorMessage = "Invalid license response structure."
                    }
                } else {
                    // Typed error contract (backend/src/utils/licenseErrors.ts):
                    // map stable codes to clear user-facing messages instead of
                    // pattern-matching free-form server text.
                    let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
                    let code = json?["code"] as? String
                    let serverErrorMsg: String
                    switch code {
                    case "LICENSE_INVALID":
                        serverErrorMsg = "Invalid key. Please check it and try again."
                    case "LICENSE_PAUSED":
                        serverErrorMsg = "License paused. Access is temporarily suspended."
                    case "LICENSE_REVOKED":
                        serverErrorMsg = "License revoked. Please enter a valid key."
                    case "LICENSE_EXPIRED":
                        serverErrorMsg = "License expired. Please renew your key."
                    case "LICENSE_INACTIVE":
                        serverErrorMsg = "License is inactive. Please contact support."
                    case "DEVICE_LIMIT_REACHED":
                        serverErrorMsg = "Device limit reached. Remove another device or contact support."
                    case "INVALID_REQUEST":
                        serverErrorMsg = "Invalid request. Please try again."
                    case "RATE_LIMITED":
                        serverErrorMsg = "Too many attempts. Please wait a minute and try again."
                    case "INTERNAL_ERROR":
                        serverErrorMsg = "Server error. Please try again later."
                    default:
                        // Missão 19.3 — todo `code` conhecido já foi tratado
                        // acima; o default só alcança corpos SEM `code` (ex.:
                        // stack trace do Prisma do backend legado) ou códigos
                        // desconhecidos. Nessos casos NUNCA se ecoa texto cru
                        // do servidor na interface — só mensagem genérica.
                        serverErrorMsg = "Invalid key, expired, or device limit reached (HTTP \(httpResponse.statusCode))"
                    }
                    await MainActor.run {
                        isLoading = false
                        errorMessage = serverErrorMsg
                    }
                }
            } catch {
                await MainActor.run {
                    isLoading = false
                    errorMessage = "Connection error: \(error.localizedDescription)"
                }
            }
        }
    }
}
