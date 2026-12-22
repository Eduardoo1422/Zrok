import SwiftUI

/// Visual tokens for every Zrok screen (auth, home, patches, bottom nav).
///
/// IDENTIDADE GLOBAL (Zrok External): fundo preto, acento laranja/dourado,
/// títulos brancos, textos secundários em cinza e verde apenas para estados
/// positivos. O tom de laranja foi amostrado da referência `referencias/
/// 3105-navegacao.jpg` (selo "Identidade Oficial 3105" e pílula "Home"),
/// cujos pixels mais saturados ficam em torno de `#fe8421`–`#ed7a10`.
/// Todo destaque que antes usava o azul `#3b82f6` passa a usar `accent`.
enum ZrokTheme {
    static let background = Color.black
    static let cardBackground = Color(hex: "#121212")
    static let cardBorder = Color(white: 0.17)
    static let primaryText = Color(white: 0.95)
    static let secondaryText = Color(white: 0.62)
    static let toggleThumb = Color(white: 0.95)
    static let toggleTrackOff = Color(white: 0.22)
    static let green = Color(red: 0.20, green: 0.76, blue: 0.42)
    static let yellow = Color(red: 0.94, green: 0.83, blue: 0.33)
    static let red = Color(red: 0.90, green: 0.40, blue: 0.36)
    /// Acento único do app: laranja/dourado Zrok External (substitui o azul).
    static let accent = Color(hex: "#f0842b")
    /// Acento em superfície escura (badges/pílulas) — mesmo tom, mais suave.
    static let accentSurface = Color(hex: "#f0842b").opacity(0.16)
    static let cornerRadius: CGFloat = 18
    static let cardCornerRadius: CGFloat = 20
    static let outerPadding: CGFloat = 20
}

/// A reusable dark card surface that is shared by every Zrok screen so the
/// look stays identical between the Activation and Info tabs.
struct ZrokCard<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        content
            .padding()
            .background(ZrokTheme.cardBackground)
            .overlay(
                RoundedRectangle(cornerRadius: ZrokTheme.cardCornerRadius, style: .continuous)
                    .stroke(ZrokTheme.cardBorder, lineWidth: 0.5)
            )
            .cornerRadius(ZrokTheme.cardCornerRadius)
    }
}

/// Subtle colored dot used by status/compat rows.
struct StatusDot: View {
    let color: Color
    var body: some View {
        Circle().fill(color).frame(width: 9, height: 9)
    }
}

