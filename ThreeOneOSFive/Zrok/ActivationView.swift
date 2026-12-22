import SwiftUI

struct ZrokHomeView: View {
    @EnvironmentObject var featureManager: ZrokFeatureManager
    @EnvironmentObject var fileOpCoordinator: FileOperationCoordinator
    @EnvironmentObject var patchStore: PatchProjectStore
    @EnvironmentObject var repositoryStore: PackageRepositoryStore
    @State private var selectedTab = 0

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.ignoresSafeArea()

            // Main Tab Content (2 tabs: Home e Catálogo publicado dinâmico).
            // Missão 21: a aba hardcoded "Patches" (SwagFunctionsView, com os
            // 6 .3105 incorporados) foi REMOVIDA — todos os patches vêm
            // exclusivamente do catálogo publicado pelo backend.
            Group {
                switch selectedTab {
                case 1:
                    // Published catalog consumed dynamically from the backend
                    // (Missão 14 → 21): any patch published from the web panel
                    // is rendered here from `/config/published` — no IPA
                    // rebuild, no embedded packages, error/empty states when
                    // the API is unavailable.
                    ZrokPublishedTabsView(syncService: featureManager.syncService)
                default:
                    ZrokHomeDashboardView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            // Bottom Navigation Capsule Bar
            SwagBottomNavView(selectedTab: $selectedTab)
        }
        .preferredColorScheme(.dark)
        .onAppear {
            featureManager.setCoordinator(fileOpCoordinator)
            featureManager.syncService.fetchPublishedConfig(manual: false)
        }
    }
}

struct ZrokHomeDashboardView: View {
    /// Compatibilidade do aparelho atual com a política 3105 — calculada em
    /// tempo real a partir da MESMA fonte usada pela validação de ativação
    /// (`ExploitSupportPolicy`), nada hardcoded.
    private var deviceSupported: Bool {
        let t = AppInfo.versionTuple
        return ExploitSupportPolicy.isSupported(
            major: t.major, minor: t.minor, patch: t.patch, build: AppInfo.osBuild
        )
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                Spacer().frame(height: 10)

                // Logo oficial (asset original do projeto — foto-logo)
                Image("foto-logo")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 84, height: 84)
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .shadow(color: ZrokTheme.accent.opacity(0.25), radius: 10)

                // Title & Author
                VStack(spacing: 6) {
                    Text("Zrok External")
                        .font(.system(size: 26, weight: .bold))
                        .foregroundColor(.white)

                    Text("Desenvolvido por eduardo")
                        .font(.system(size: 14))
                        .foregroundColor(.gray)
                }

                // Official Identity Badge
                HStack(spacing: 6) {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundColor(ZrokTheme.accent)
                        .font(.system(size: 14))
                    Text("Identidade Oficial 3105")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(ZrokTheme.accent)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(ZrokTheme.accent.opacity(0.12))
                .cornerRadius(20)
                .overlay(
                    RoundedRectangle(cornerRadius: 20)
                        .stroke(ZrokTheme.accent.opacity(0.4), lineWidth: 1)
                )

                // Supported iOS Versions Section — valores lidos de
                // ExploitSupportPolicy (a mesma política que o app aplica).
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Versões de iOS Suportadas")
                            .font(.system(size: 20, weight: .bold))
                            .foregroundColor(.white)

                        Text("3105 is verified on the ranges below. Unsupported builds are blocked.")
                            .font(.system(size: 12))
                            .foregroundColor(.gray)
                    }
                    .padding(.horizontal, 4)

                    VStack(spacing: 12) {
                        versionRow(version: "iOS 17", range: ExploitSupportPolicy.verifiedIOS17Range)
                        versionRow(version: "iOS 18", range: ExploitSupportPolicy.verifiedIOS18Range)
                        versionRow(version: "iOS 26", range: ExploitSupportPolicy.verifiedIOS26Range)
                        betaVersionRow()
                    }
                }
                .padding(.horizontal, 16)

                // Device Footer — versão/build REAIS do aparelho em execução.
                deviceFooter

                Spacer().frame(height: 100)
            }
            .padding(.horizontal, 16)
        }
    }

    /// Linha de rodapé com a versão dinâmica do aparelho e o veredito da
    /// política de suporte (verdade via ExploitSupportPolicy.isSupported).
    private var deviceFooter: some View {
        VStack(spacing: 6) {
            Text("This device: iOS \(AppInfo.osVersion) (\(AppInfo.osBuild))")
                .font(.system(size: 12, design: .monospaced))
                .foregroundColor(.gray)

            HStack(spacing: 6) {
                Image(systemName: deviceSupported ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .font(.system(size: 12))
                    .foregroundColor(deviceSupported ? ZrokTheme.green : ZrokTheme.accent)
                Text(
                    deviceSupported
                        ? "Dispositivo compatível com a política 3105"
                        : "Fora da política verificada — exploit bloqueado"
                )
                .font(.system(size: 12, weight: .medium))
                .foregroundColor(deviceSupported ? ZrokTheme.green : ZrokTheme.accent)
            }
        }
        .padding(.top, 4)
    }

    private func versionRow(version: String, range: String) -> some View {
        HStack {
            HStack(spacing: 10) {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundColor(.green)
                    .font(.system(size: 16))
                Text(version)
                    .font(.system(size: 15, weight: .bold))
                    .foregroundColor(.white)
            }
            Spacer()
            Text(range)
                .font(.system(size: 14, weight: .medium))
                .foregroundColor(.gray)
        }
        .padding(16)
        .background(Color.white.opacity(0.04))
        .cornerRadius(14)
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(Color.white.opacity(0.08), lineWidth: 1)
        )
    }

    /// Builds de beta lidos de `ExploitSupportPolicy.verifiedIOS27Builds`
    /// (fonte única — os mesmos builds que desbloqueiam a ativação).
    private var betaVersionRow: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                HStack(spacing: 10) {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundColor(.green)
                        .font(.system(size: 16))
                    Text("iOS 27.0")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(.white)
                }
                Spacer()
                Text("Beta")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(ZrokTheme.accent)
            }

            Divider().background(Color.white.opacity(0.1))

            VStack(alignment: .leading, spacing: 6) {
                ForEach(ExploitSupportPolicy.verifiedIOS27Builds.indices, id: \.self) { i in
                    betaSubRow(entry: ExploitSupportPolicy.verifiedIOS27Builds[i])
                }
            }
        }
        .padding(16)
        .background(Color.white.opacity(0.04))
        .cornerRadius(14)
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(ZrokTheme.accent.opacity(0.5), lineWidth: 1)
        )
    }

    private func betaSubRow(entry: (beta: Int, publicBeta: Int?, build: String)) -> some View {
        let name = entry.publicBeta.map { "Developer Beta \(entry.beta) · Public Beta \($0)" }
            ?? "Developer Beta \(entry.beta)"
        // Destaque para o build em execução neste aparelho (ou betas públicas).
        let highlight = entry.build == AppInfo.osBuild || entry.publicBeta != nil

        return HStack {
            Text(name)
                .font(.system(size: 13))
                .foregroundColor(highlight ? ZrokTheme.accent : .gray)
            Spacer()
            Text(entry.build)
                .font(.system(size: 13, design: .monospaced))
                .foregroundColor(highlight ? ZrokTheme.accent : .gray)
        }
    }
}
