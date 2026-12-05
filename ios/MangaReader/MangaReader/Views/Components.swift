import SwiftUI

extension Color {
    init?(hex: String) {
        var value = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.hasPrefix("#") {
            value.removeFirst()
        }
        guard value.count == 6, let number = UInt64(value, radix: 16) else {
            return nil
        }
        self.init(
            red: Double((number >> 16) & 0xFF) / 255,
            green: Double((number >> 8) & 0xFF) / 255,
            blue: Double(number & 0xFF) / 255
        )
    }
}

struct ConnectionPill: View {
    let status: ConnectionStatus

    private var color: Color {
        switch status {
        case .connected:
            return .green
        case .connecting:
            return .orange
        case .disconnected:
            return .gray
        case .error:
            return .red
        }
    }

    var body: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: 7, height: 7)
            Text(status.label)
                .font(.caption2.weight(.semibold))
                .lineLimit(1)
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 5)
        .background(.ultraThinMaterial, in: Capsule())
    }
}

struct RemoteImage: View {
    let url: URL?
    var aspectRatio: CGFloat = 2 / 3
    var placeholder: String = "photo"

    var body: some View {
        AsyncImage(url: url, transaction: Transaction(animation: .easeInOut(duration: 0.2))) { phase in
            switch phase {
            case let .success(image):
                image
                    .resizable()
                    .scaledToFill()
            case .failure:
                placeholderView(systemName: "exclamationmark.triangle")
            case .empty:
                ZStack {
                    Color.white.opacity(0.05)
                    ProgressView()
                        .tint(.white.opacity(0.7))
                }
            @unknown default:
                placeholderView(systemName: placeholder)
            }
        }
        .aspectRatio(aspectRatio, contentMode: .fit)
        .frame(maxWidth: .infinity)
        .clipped()
    }

    private func placeholderView(systemName: String) -> some View {
        ZStack {
            LinearGradient(
                colors: [Color.white.opacity(0.08), Color.white.opacity(0.02)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Image(systemName: systemName)
                .font(.title2)
                .foregroundStyle(.white.opacity(0.35))
        }
    }
}

struct MangaCard: View {
    @EnvironmentObject private var library: LibraryStore
    let manga: Manga

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ZStack(alignment: .bottom) {
                RemoteImage(url: library.coverURL(for: manga), aspectRatio: 2 / 3)

                LinearGradient(
                    colors: [.clear, .black.opacity(0.8)],
                    startPoint: .center,
                    endPoint: .bottom
                )
                .allowsHitTesting(false)

                if manga.progress > 0 {
                    VStack(spacing: 0) {
                        Spacer()
                        GeometryReader { proxy in
                            Rectangle()
                                .fill(.white.opacity(0.9))
                                .frame(width: proxy.size.width * CGFloat(manga.progress), height: 3)
                        }
                        .frame(height: 3)
                    }
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(.white.opacity(0.08), lineWidth: 1)
            }

            Text(manga.title)
                .font(.subheadline.weight(.semibold))
                .lineLimit(2)
                .foregroundStyle(.primary)

            Text(manga.currentChapterTitle ?? "Sin empezar")
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
    }
}
