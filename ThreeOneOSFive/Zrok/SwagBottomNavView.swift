import SwiftUI

/// Barra de navegação inferior — referência visual: `referencias/3105-navegacao.jpg`
/// (a única referência desta barra; não deve ser confundida com o conteúdo das telas).
///
/// Somente duas opções: **Início** e **Patches**.
/// - Barra escura em formato arredondado (cápsula), integrada ao fundo preto.
/// - Opção selecionada destacada em laranja/dourado; não selecionada em cinza.
/// - Animação discreta na troca de aba, área de toque ≥ 44pt e respeito à
///   safe area do iOS (a view fica dentro da safe area, sem `ignoresSafeArea`).
struct SwagBottomNavView: View {
    @Binding var selectedTab: Int

    private let tabs: [(title: String, icon: String)] = [
        ("Início", "house.fill"),
        ("Patches", "cube.box.fill")
    ]

    var body: some View {
        HStack(spacing: 6) {
            ForEach(tabs.indices, id: \.self) { index in
                let tab = tabs[index]
                let isSelected = selectedTab == index

                Button {
                    guard !isSelected else { return }
                    withAnimation(.easeInOut(duration: 0.22)) {
                        selectedTab = index
                    }
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: tab.icon)
                            .font(.system(size: 19, weight: .semibold))
                        Text(tab.title)
                            .font(.system(size: 11, weight: isSelected ? .semibold : .regular))
                    }
                    .foregroundColor(isSelected ? ZrokTheme.accent : ZrokTheme.secondaryText)
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: 46)
                    .padding(.vertical, 8)
                    .background(
                        Capsule()
                            .fill(isSelected ? ZrokTheme.accent.opacity(0.18) : Color.clear)
                            .overlay(
                                Capsule()
                                    .stroke(
                                        isSelected ? ZrokTheme.accent.opacity(0.75) : Color.clear,
                                        lineWidth: 1
                                    )
                            )
                    )
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(tab.title)
                .accessibilityAddTraits(isSelected ? [.isSelected] : [])
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(
            Capsule()
                .fill(Color(white: 0.15))
                .overlay(
                    Capsule().stroke(Color.white.opacity(0.10), lineWidth: 1)
                )
        )
        .padding(.horizontal, 40)
        // Mantém a barra dentro da safe area inferior do iOS (home indicator).
        .padding(.bottom, 8)
    }
}
