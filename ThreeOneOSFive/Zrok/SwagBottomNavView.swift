import SwiftUI

struct SwagBottomNavView: View {
    @Binding var selectedTab: Int

    let tabs = [
        ("Home", "house.fill"),
        // Missão 21 — única aba de patches: catálogo dinâmico publicado pelo
        // backend. A aba hardcoded anterior ("Patches" → SwagFunctionsView,
        // lista fixa de 6 patches com .3105 no IPA) foi removida.
        ("Catálogo", "square.grid.2x2.fill")
    ]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(tabs.indices, id: \.self) { index in
                let tab = tabs[index]
                let isSelected = selectedTab == index

                Button(action: {
                    selectedTab = index
                }) {
                    VStack(spacing: 4) {
                        Image(systemName: tab.1)
                            .font(.system(size: 20))
                        Text(tab.0)
                            .font(.system(size: 11, weight: isSelected ? .semibold : .regular))
                    }
                    .foregroundColor(isSelected ? ZrokTheme.accent : .gray)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                    .background(
                        isSelected ?
                        Capsule()
                            .fill(ZrokTheme.accent.opacity(0.18))
                            .overlay(Capsule().stroke(ZrokTheme.accent.opacity(0.6), lineWidth: 1))
                        : nil
                    )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(
            Capsule()
                .fill(Color(uiColor: .darkGray).opacity(0.9))
                .background(.ultraThinMaterial)
                .clipShape(Capsule())
                .overlay(
                    Capsule().stroke(Color.white.opacity(0.15), lineWidth: 1)
                )
        )
        .padding(.horizontal, 40)
        .padding(.bottom, 8)
    }
}
