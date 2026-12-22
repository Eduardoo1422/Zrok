import SwiftUI

struct ZrokPublishedTabsView: View {
    @ObservedObject var syncService: RemoteAppConfigSyncService
    @State private var activeTabId: String = ""
    @State private var toggleStates: [String: Bool] = [:]
    @State private var actionStatus: [String: String] = [:]
    @State private var isExecutingAction: [String: Bool] = [:]
    @State private var publishedReceipts: [String: PatchTransactionReceipt] = [:]
    // Catalog version currently applied per element (resourceId-keyed in
    // UserDefaults): lets the UI detect "Atualização disponível" and offer a
    // re-download when the panel publishes a new version.
    @State private var appliedVersions: [String: String] = [:]
    @State private var showRestoreAlert = false
    @State private var targetRestoreId: String? = nil
    // Missão 17.1 — patches applied through this catalog whose resource is no
    // longer published. Removing a patch on the panel deletes its element from
    // the published config, and receipts were only ever loaded by iterating
    // those elements: the patch stayed applied on the device while the ONLY UI
    // path to its receipt disappeared. Orphans are kept visible and restorable
    // instead of silently stranded. Keyed by resourceId (the persistence key).
    @State private var orphanReceipts: [String: PatchTransactionReceipt] = [:]
    @State private var orphanNames: [String: String] = [:]
    @State private var targetOrphanRestoreId: String? = nil
    @State private var showOrphanRestoreAlert = false

    var body: some View {
        VStack(spacing: 0) {
            // Sync health banner (Missão 14): the catalog being displayed may
            // be the cached copy. When the last fetch failed, say so instead
            // of silently showing stale data as if it were fresh.
            if let syncError = syncService.lastError {
                HStack(spacing: 8) {
                    Text("⚠️")
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Falha de sincronização — exibindo dados locais")
                            .font(.caption.bold())
                        Text(syncError)
                            .font(.caption2)
                        if let at = syncService.lastSyncAt {
                            Text("Última atualização: \(at.formatted(date: .abbreviated, time: .shortened))")
                                .font(.caption2)
                        }
                    }
                    Spacer()
                }
                .foregroundColor(ZrokTheme.accent)
                .padding(10)
                .background(ZrokTheme.accent.opacity(0.12))
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(ZrokTheme.accent.opacity(0.4), lineWidth: 1)
                )
                .padding(.horizontal, 12)
                .padding(.top, 8)
            }

            // Tab Selector Bar
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(syncService.remoteTabs.indices, id: \.self) { idx in
                        let tab = syncService.remoteTabs[idx]
                        if let id = tab["id"] as? String,
                           let name = tab["name"] as? String,
                           let icon = tab["icon"] as? String {
                            Button {
                                activeTabId = id
                            } label: {
                                HStack(spacing: 6) {
                                    Text(icon)
                                    Text(name)
                                        .font(.subheadline.bold())
                                }
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(activeTabId == id ? syncService.themeButtonColor : syncService.themeCardBackground)
                                .foregroundColor(syncService.themeTextColor)
                                .cornerRadius(8)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8)
                                        .stroke(syncService.themeBorderColor, lineWidth: 1)
                                )
                            }
                        }
                    }
                    // Manual refresh (Missão 15, Etapa 6): the user can request
                    // a catalog update on demand in addition to init /
                    // foreground / 30s polling. `manual: true` reports its own
                    // errors to the sync banner.
                    Spacer(minLength: 8)
                    Button {
                        syncService.fetchPublishedConfig(manual: true)
                    } label: {
                        HStack(spacing: 4) {
                            if syncService.isSyncing {
                                ProgressView()
                                    .progressViewStyle(CircularProgressViewStyle(tint: syncService.themeTextColor))
                                    .scaleEffect(0.7)
                            } else {
                                Text("⟳")
                            }
                            Text("Atualizar")
                                .font(.caption.bold())
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(syncService.themeCardBackground)
                        .foregroundColor(syncService.themeTextColor)
                        .cornerRadius(8)
                        .overlay(
                            RoundedRectangle(cornerRadius: 8)
                                .stroke(syncService.themeBorderColor, lineWidth: 1)
                        )
                    }
                    .disabled(syncService.isSyncing)
                }
                .padding(.horizontal)
                .padding(.vertical, 8)
            }
            .background(syncService.themeCardBackground.opacity(0.5))

            // Elements of Active Tab
            ScrollView {
                VStack(spacing: 12) {
                    let currentTab = syncService.remoteTabs.first(where: { ($0["id"] as? String) == activeTabId }) ?? syncService.remoteTabs.first

                    // Cabeçalho visual da aba Patches: asset original
                    // `free-fire` (proporção preservada, tamanho compacto) —
                    // apenas quando há catálogo carregado.
                    if !syncService.remoteTabs.isEmpty {
                        Image("free-fire")
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: .infinity)
                            .frame(maxHeight: 140)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(syncService.themeBorderColor, lineWidth: 1)
                            )
                            .accessibilityLabel("Free Fire")
                    }

                    if syncService.remoteTabs.isEmpty {
                        // Missão 21, §2/§5 — estado de erro apropriado quando a
                        // API está indisponível (ou nunca respondeu) e estado
                        // vazio quando o backend não tem patches publicados.
                        // Nunca se exibe lista fixa embutida nem simula
                        // disponibilidade de patches.
                        VStack(spacing: 10) {
                            Image(systemName: syncService.lastError != nil ? "wifi.exclamationmark" : "square.grid.2x2")
                                .font(.system(size: 34))
                                .foregroundColor(syncService.themeSecondaryText)
                            Text(syncService.lastError != nil
                                 ? "Não foi possível carregar o catálogo"
                                 : "Nenhum patch publicado ainda")
                                .font(.subheadline.bold())
                                .foregroundColor(syncService.themeTextColor)
                            Text(syncService.lastError != nil
                                 ? "Verifique sua conexão e toque em Atualizar. O app não exibe patches embutidos sem o backend."
                                 : "Os patches publicados no painel aparecerão aqui automaticamente, sem precisar de nova versão do app.")
                                .font(.caption)
                                .multilineTextAlignment(.center)
                                .foregroundColor(syncService.themeSecondaryText)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 40)
                        .padding(.horizontal, 16)
                    } else if let currentTab = currentTab,
                       let elements = currentTab["elements"] as? [[String: Any]] {
                        ForEach(elements.indices, id: \.self) { idx in
                            let elem = elements[idx]
                            let elemId = elem["id"] as? String ?? "elem-\(idx)"
                            let name = elem["name"] as? String ?? "Function"
                            let desc = elem["description"] as? String ?? ""
                            let icon = elem["icon"] as? String ?? "⚡"
                            let type = elem["type"] as? String ?? "toggle"
                            let defaultEnabled = elem["enabled"] as? Bool ?? true
                            // CONTRACT (Missão 14): an element WITHOUT a real
                            // resourceId is NOT downloadable. The old silent
                            // fallback (`?? elemId`) issued a POST to a URL
                            // built from the element id, which 404'd and made
                            // the patch look broken. Now the id is kept
                            // optional and the UI shows an explicit
                            // "unavailable" state instead of executing.
                            let resourceId = elem["resourceId"] as? String
                            // Version may arrive as String (ResourceVersion) or
                            // Int (defensive parsing for older payloads).
                            let version = (elem["version"] as? String) ?? ((elem["version"] as? Int).map { String($0) })
                            // Published SHA-256 of the package: verified by the
                            // download manager before decoding (transport
                            // integrity) and used to skip re-downloads.
                            let expectedSha256 = elem["sha256"] as? String
                            // Destination bundle declared by the catalog —
                            // pre-flighted before download/apply (Etapa 5).
                            let targetBundleId = elem["targetBundleId"] as? String
                            // Operational status from the panel (Etapa 5/10 of
                            // Missão 15): GREEN = Disponível, YELLOW = Em
                            // manutenção (visible but NOT executable), RED = Em
                            // desenvolvimento (never offered as usable). The
                            // backend always publishes `status` for action
                            // elements; the default only covers legacy/demo
                            // entries that predate the field.
                            let availability = elem["status"] as? String ?? "GREEN"

                            elementView(
                                id: elemId,
                                resourceId: resourceId,
                                expectedSha256: expectedSha256,
                                targetBundleId: targetBundleId,
                                type: type,
                                name: name,
                                description: desc,
                                icon: icon,
                                defaultEnabled: defaultEnabled,
                                version: version,
                                availability: availability
                            )
                        }
                    } else {
                        Text("Nenhum elemento publicado nesta aba.")
                            .foregroundColor(syncService.themeSecondaryText)
                            .padding(.top, 40)
                    }
                    // Missão 17.1: patches applied through this catalog but
                    // removed from it. They stay applied on this device;
                    // they remain restorable here instead of being stranded.
                    if !orphanReceipts.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("REMOVIDOS DO CATÁLOGO")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundColor(syncService.themeSecondaryText)
                            Text("Ainda aplicados neste aparelho. Restaurar volta ao estado anterior.")
                                .font(.system(size: 12))
                                .foregroundColor(syncService.themeSecondaryText)
                            ForEach(orphanReceipts.keys.sorted(), id: \.self) { resourceId in
                                HStack(spacing: 12) {
                                    Image(systemName: "tray.full")
                                        .font(.system(size: 18))
                                        .foregroundColor(syncService.themeSecondaryText)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(orphanNames[resourceId] ?? "Patch removido do catálogo")
                                            .font(.system(size: 15, weight: .bold))
                                            .foregroundColor(syncService.themeTextColor)
                                    }
                                    Spacer()
                                    Button(action: {
                                        targetOrphanRestoreId = resourceId
                                        showOrphanRestoreAlert = true
                                    }) {
                                        Text("Restaurar")
                                            .font(.caption.bold())
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 6)
                                            .background(Color.red.opacity(0.8))
                                            .foregroundColor(.white)
                                            .cornerRadius(6)
                                    }
                                }
                                .padding(12)
                                .background(syncService.themeCardBackground)
                                .cornerRadius(10)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 10)
                                        .stroke(syncService.themeBorderColor, lineWidth: 1)
                                )
                            }
                        }
                        .padding(.top, 12)
                    }
                    // Bottom inset so the last element is not hidden behind
                    // the floating bottom navigation bar.
                    Spacer().frame(height: 90)
                }
                .padding()
            }
        }
        .background(syncService.themeBackground)
        .alert(isPresented: $showRestoreAlert) {
            Alert(
                title: Text("Restaurar Patch"),
                message: Text("Deseja realmente restaurar este patch publicado para o estado original utilizando o recibo da transação?"),
                primaryButton: .destructive(Text("Restaurar")) {
                    if let id = targetRestoreId, let receipt = publishedReceipts[id] {
                        isExecutingAction[id] = true
                        actionStatus[id] = nil
                        let res = ZrokPatchDownloadManager.shared.restorePatch(receipt: receipt)
                        isExecutingAction[id] = false
                        switch res {
                        case .success:
                            // Find corresponding resourceId for persistence cleanup
                            for tab in syncService.remoteTabs {
                                if let elements = tab["elements"] as? [[String: Any]] {
                                    for elem in elements {
                                        // Only clean up when the element really
                                        // carries its resource id — falling back
                                        // to the element id would delete another
                                        // patch's persisted receipt key.
                                        if let elemId = elem["id"] as? String, elemId == id,
                                           let resId = elem["resourceId"] as? String {
                                            UserDefaults.standard.removeObject(forKey: "ZrokPublishedProjectID_\(resId)")
                                            UserDefaults.standard.removeObject(forKey: "ZrokPublishedVersion_\(resId)")
                                        }
                                    }
                                }
                            }
                            publishedReceipts.removeValue(forKey: id)
                            appliedVersions.removeValue(forKey: id)
                            actionStatus[id] = "✓ Restaurado com sucesso"
                        case .failure(let error):
                            actionStatus[id] = "⚠️ Erro ao restaurar: \(error.localizedDescription)"
                        }
                    }
                    targetRestoreId = nil
                },
                secondaryButton: .cancel {
                    targetRestoreId = nil
                }
            )
        }
        // Missão 17.1: restore of a patch that was removed from the
        // published catalog but is still applied on this device.
        .alert(isPresented: $showOrphanRestoreAlert) {
            Alert(
                title: Text("Restaurar Patch"),
                message: Text("Deseja realmente restaurar este patch removido do catálogo para o estado original utilizando o recibo da transação?"),
                primaryButton: .destructive(Text("Restaurar")) {
                    if let id = targetOrphanRestoreId, let receipt = orphanReceipts[id] {
                        isExecutingAction[id] = true
                        actionStatus[id] = nil
                        let res = ZrokPatchDownloadManager.shared.restorePatch(receipt: receipt)
                        isExecutingAction[id] = false
                        switch res {
                        case .success:
                            // The patch is restored: drop the per-resource
                            // persistence keys so the orphan disappears.
                            UserDefaults.standard.removeObject(forKey: "ZrokPublishedProjectID_\(id)")
                            UserDefaults.standard.removeObject(forKey: "ZrokPublishedVersion_\(id)")
                            UserDefaults.standard.removeObject(forKey: "ZrokPublishedName_\(id)")
                            orphanReceipts.removeValue(forKey: id)
                            orphanNames.removeValue(forKey: id)
                        case .failure(let error):
                            actionStatus[id] = "⚠️ Erro ao restaurar: \(error.localizedDescription)"
                        }
                    }
                    targetOrphanRestoreId = nil
                },
                secondaryButton: .cancel {
                    targetOrphanRestoreId = nil
                }
            )
        }
        .onAppear {
            if activeTabId.isEmpty, let first = syncService.remoteTabs.first, let id = first["id"] as? String {
                activeTabId = id
            }
            initializeToggleStates()
            loadPersistedPublishedReceipts()
            loadOrphanedReceipts()
        }
        .onReceive(syncService.$remoteTabs) { newTabs in
            if activeTabId.isEmpty, let first = newTabs.first, let id = first["id"] as? String {
                activeTabId = id
            }
            initializeToggleStates()
            loadPersistedPublishedReceipts()
            loadOrphanedReceipts()
        }
    }

    private func loadPersistedPublishedReceipts() {
        let defaults = UserDefaults.standard
        for tab in syncService.remoteTabs {
            if let elements = tab["elements"] as? [[String: Any]] {
                for elem in elements {
                    // Receipts are keyed by the REAL resource id only. An
                    // element without resourceId has no downloadable package,
                    // so there is nothing to restore for it (and no silent
                    // fallback to the element id, which could attach another
                    // patch's receipt to this element).
                    if let id = elem["id"] as? String,
                       let resourceId = elem["resourceId"] as? String,
                       let projectIDString = defaults.string(forKey: "ZrokPublishedProjectID_\(resourceId)"),
                       let projectID = UUID(uuidString: projectIDString),
                       let receipt = DevicePatchService.latestReceipt(projectID: projectID) {
                        publishedReceipts[id] = receipt
                        appliedVersions[id] = defaults.string(forKey: "ZrokPublishedVersion_\(resourceId)")
                    }
                }
            }
        }
    }

    /// Missão 17.1 — finds catalog-applied patches whose resource vanished
    /// from the published catalog. `DevicePatchService.latestReceipt` only
    /// returns journals in `.applied`/`.prepared`, so a patch that was already
    /// restored is NOT reported as an orphan. The element name is persisted at
    /// apply time (`ZrokPublishedName_<resourceId>`); legacy applications
    /// predate that key and fall back to a generic label.
    private func loadOrphanedReceipts() {
        let defaults = UserDefaults.standard
        let prefix = "ZrokPublishedProjectID_"

        var presentResourceIds = Set<String>()
        for tab in syncService.remoteTabs {
            if let elements = tab["elements"] as? [[String: Any]] {
                for elem in elements {
                    if let resId = elem["resourceId"] as? String {
                        presentResourceIds.insert(resId)
                    }
                }
            }
        }

        var foundReceipts: [String: PatchTransactionReceipt] = [:]
        var foundNames: [String: String] = [:]
        for (key, value) in defaults.dictionaryRepresentation() where key.hasPrefix(prefix) {
            guard let projectIDString = value as? String,
                  let projectID = UUID(uuidString: projectIDString) else { continue }
            let resourceId = String(key.dropFirst(prefix.count))
            // Still published -> handled by the normal element UI, not here.
            guard !resourceId.isEmpty, !presentResourceIds.contains(resourceId) else { continue }
            guard let receipt = DevicePatchService.latestReceipt(projectID: projectID) else { continue }
            foundReceipts[resourceId] = receipt
            foundNames[resourceId] = defaults.string(forKey: "ZrokPublishedName_\(resourceId)")
                ?? "Patch removido do catálogo"
        }
        orphanReceipts = foundReceipts
        orphanNames = foundNames
    }

    private func initializeToggleStates() {
        for tab in syncService.remoteTabs {
            if let elements = tab["elements"] as? [[String: Any]] {
                for elem in elements {
                    if let id = elem["id"] as? String, let enabled = elem["enabled"] as? Bool {
                        // Missão 17.1: sync on every catalog update so that a
                        // category/feature disable (Propagação de categoria)
                        // is immediately reflected in the toggle, not only
                        // on the first seed.
                        toggleStates[id] = enabled
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func elementView(id: String, resourceId: String?, expectedSha256: String? = nil, targetBundleId: String? = nil, type: String, name: String, description: String, icon: String, defaultEnabled: Bool, version: String? = nil, availability: String = "GREEN") -> some View {
        let isEnabledBinding = Binding(
            get: { toggleStates[id] ?? defaultEnabled },
            set: { toggleStates[id] = $0 }
        )

        let statusText = actionStatus[id]
        let loading = isExecutingAction[id] ?? false

        switch type {
        case "separator":
            Divider()
                .background(syncService.themeBorderColor)
                .padding(.vertical, 4)

        case "card":
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(icon)
                        .font(.title3)
                    Text(name)
                        .font(.headline)
                        .foregroundColor(syncService.themeTextColor)
                }
                if !description.isEmpty {
                    Text(description)
                        .font(.subheadline)
                        .foregroundColor(syncService.themeSecondaryText)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(syncService.themeCardBackground)
            .cornerRadius(12)
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .stroke(syncService.themeBorderColor, lineWidth: 1)
            )

        case "info":
            HStack(spacing: 12) {
                Text(icon)
                    .font(.title2)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .font(.subheadline.bold())
                        .foregroundColor(syncService.themeTextColor)
                    if !description.isEmpty {
                        Text(description)
                            .font(.caption)
                            .foregroundColor(syncService.themeSecondaryText)
                    }
                }
                Spacer()
                Text("INFO")
                    .font(.caption2.bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(ZrokTheme.accent.opacity(0.2))
                    .foregroundColor(ZrokTheme.accent)
                    .cornerRadius(6)
            }
            .padding(12)
            .background(syncService.themeCardBackground)
            .cornerRadius(10)
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .stroke(syncService.themeBorderColor, lineWidth: 1)
            )

        case "action":
            let isApplied = publishedReceipts[id] != nil
            // New catalog version vs. what is applied on this device: when
            // they differ the button becomes "Atualizar" (restore old +
            // download new) instead of staying on "Restaurar" forever.
            let hasNewVersion = isApplied
                && version != nil
                && appliedVersions[id] != nil
                && appliedVersions[id] != version
            // Availability states from the panel (Missão 15, Etapa 10):
            //  - YELLOW "Em manutenção": visible, but execution is blocked.
            //  - RED    "Em desenvolvimento": never offered as usable.
            // Restoring (reverting an applied package) stays allowed in both
            // states — it removes the patch instead of applying a new one.
            let executionBlocked = (availability == "YELLOW" || availability == "RED") && !isApplied
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 12) {
                    Text(icon)
                        .font(.title2)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(name)
                                .font(.subheadline.bold())
                                .foregroundColor(syncService.themeTextColor)
                            if isApplied {
                                Text("• Aplicado")
                                    .font(.caption2.bold())
                                    .foregroundColor(.green)
                            }
                            if let version = version {
                                Text("v\(version)")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(ZrokTheme.accent.opacity(0.15))
                                    .foregroundColor(ZrokTheme.accent)
                                    .cornerRadius(4)
                            }
                            if hasNewVersion {
                                Text("Atualização disponível")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(ZrokTheme.accent.opacity(0.18))
                                    .foregroundColor(ZrokTheme.accent)
                                    .cornerRadius(4)
                            }
                            if !defaultEnabled {
                                // Availability comes from the admin panel
                                // (Feature.enabled synced into the element).
                                Text("Indisponível")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(ZrokTheme.accent.opacity(0.18))
                                    .foregroundColor(ZrokTheme.accent)
                                    .cornerRadius(4)
                            }
                            if resourceId == nil {
                                // Explicit contract state (Missão 14): this
                                // element has no published resource behind it,
                                // so it can never be downloaded. Shown as a
                                // distinct badge instead of a silent 404.
                                Text("Sem pacote")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.red.opacity(0.18))
                                    .foregroundColor(.red)
                                    .cornerRadius(4)
                            }
                            if availability == "YELLOW" {
                                // Em manutenção: visible, not executable.
                                Text("Em manutenção")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.yellow.opacity(0.22))
                                    .foregroundColor(.yellow)
                                    .cornerRadius(4)
                            } else if availability == "RED" {
                                // Em desenvolvimento: never usable.
                                Text("Em desenvolvimento")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.purple.opacity(0.22))
                                    .foregroundColor(.purple)
                                    .cornerRadius(4)
                            }
                        }
                        if !description.isEmpty {
                            Text(description)
                                .font(.caption)
                                .foregroundColor(syncService.themeSecondaryText)
                        }
                        if let target = targetBundleId, !target.isEmpty {
                            Text("Alvo: \(target)")
                                .font(.caption2)
                                .foregroundColor(syncService.themeSecondaryText)
                        }
                    }
                    Spacer()
                    Button(action: {
                        if isApplied && !hasNewVersion {
                            targetRestoreId = id
                            showRestoreAlert = true
                        } else if executionBlocked {
                            // Defense in depth: even though the button is
                            // disabled, never start a download for a patch the
                            // panel marks as Em manutenção / Em desenvolvimento.
                            actionStatus[id] = availability == "YELLOW"
                                ? "⚠️ Patch em manutenção — indisponível para execução no momento."
                                : "⚠️ Patch em desenvolvimento — ainda não liberado para execução."
                        } else if let resourceId = resourceId {
                            // Destination pre-flight (Etapa 5): when the
                            // catalog declares the target bundle, verify the
                            // container resolves AND is an application
                            // container BEFORE downloading — a package whose
                            // destination cannot be determined safely is
                            // blocked with an explicit, comprehensible error.
                            if let target = targetBundleId, !target.isEmpty {
                                guard let containerPath = ContainerStore.resolveAppContainerPath(bundleID: target),
                                      ContainerStore.isApplicationContainerPath(containerPath) else {
                                    actionStatus[id] = "⚠️ Pacote bloqueado: destino seguro não determinado (container de \(target) indisponível)."
                                    return
                                }
                            }
                            isExecutingAction[id] = true
                            actionStatus[id] = nil

                            // Updating an applied patch requires reverting the
                            // current version first: the executor refuses to
                            // write over an active project (projectAlreadyApplied).
                            if isApplied, let oldReceipt = publishedReceipts[id] {
                                switch ZrokPatchDownloadManager.shared.restorePatch(receipt: oldReceipt) {
                                case .success:
                                    publishedReceipts.removeValue(forKey: id)
                                    appliedVersions.removeValue(forKey: id)
                                    UserDefaults.standard.removeObject(forKey: "ZrokPublishedProjectID_\(resourceId)")
                                    UserDefaults.standard.removeObject(forKey: "ZrokPublishedVersion_\(resourceId)")
                                case .failure(let restoreErr):
                                    actionStatus[id] = "⚠️ Não foi possível atualizar: \(restoreErr.localizedDescription)"
                                    isExecutingAction[id] = false
                                    return
                                }
                            }

                            // Execute download and apply via ZrokPatchDownloadManager securely using active session credentials.
                            // The published SHA-256 travels along so the manager
                            // can verify the bytes and skip re-downloading a
                            // package already cached for this exact version.
                            ZrokPatchDownloadManager.shared.downloadAndApplyPatch(
                                resourceID: resourceId,
                                expectedSha256: expectedSha256
                            ) { result in
                                isExecutingAction[id] = false
                                switch result {
                                case .success(let receipt):
                                    UserDefaults.standard.set(receipt.projectID.uuidString, forKey: "ZrokPublishedProjectID_\(resourceId)")
                                    // Persist the element name so that if this
                                    // patch is later removed from the catalog
                                    // (Missão 17.1), the orphan section can still
                                    // label it instead of showing a key/UUID.
                                    if !name.isEmpty {
                                        UserDefaults.standard.set(name, forKey: "ZrokPublishedName_\(resourceId)")
                                    }
                                    if let version = version {
                                        UserDefaults.standard.set(version, forKey: "ZrokPublishedVersion_\(resourceId)")
                                        appliedVersions[id] = version
                                    }
                                    publishedReceipts[id] = receipt
                                    actionStatus[id] = "✓ Aplicado com sucesso"
                                case .failure(let error):
                                    actionStatus[id] = "⚠️ Erro: \(error.localizedDescription)"
                                }
                            }
                        } else {
                            // No resourceId published: fail fast with a clear
                            // message instead of requesting a fake URL.
                            actionStatus[id] = "⚠️ Patch sem recurso publicado — indisponível para execução."
                        }
                    }) {
                        if loading {
                            ProgressView()
                                .progressViewStyle(CircularProgressViewStyle(tint: .white))
                                .frame(width: 40, height: 24)
                        } else {
                            Text(isApplied ? (hasNewVersion ? "Atualizar" : "Restaurar") : "Executar")
                                .font(.caption.bold())
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(isApplied ? Color.red.opacity(0.8) : syncService.themeButtonColor)
                                .foregroundColor(.white)
                                .cornerRadius(6)
                        }
                    }
                    .disabled(loading || !defaultEnabled || resourceId == nil || executionBlocked)
                }

                if let status = statusText {
                    Text(status)
                        .font(.caption2)
                        .foregroundColor(status.contains("✓") ? ZrokTheme.green : .red)
                        .padding(.top, 2)
                }
            }
            .padding(12)
            .background(syncService.themeCardBackground)
            .cornerRadius(10)
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .stroke(syncService.themeBorderColor, lineWidth: 1)
            )

        default: // "toggle"
            HStack(spacing: 12) {
                Text(icon)
                    .font(.title2)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .font(.subheadline.bold())
                        .foregroundColor(syncService.themeTextColor)
                    if !description.isEmpty {
                        Text(description)
                            .font(.caption)
                            .foregroundColor(syncService.themeSecondaryText)
                    }
                }
                Spacer()
                Toggle("", isOn: isEnabledBinding)
                    .labelsHidden()
                    .tint(syncService.themeButtonColor)
            }
            .padding(12)
            .background(syncService.themeCardBackground)
            .cornerRadius(10)
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .stroke(syncService.themeBorderColor, lineWidth: 1)
            )
        }
    }
}
