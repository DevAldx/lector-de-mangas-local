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

extension MangaStatus {
    var color: Color {
        switch self {
        case .new:
            return Color(red: 59.0 / 255.0, green: 130.0 / 255.0, blue: 246.0 / 255.0)
        case .pending:
            return Color(red: 148.0 / 255.0, green: 163.0 / 255.0, blue: 184.0 / 255.0)
        case .reading:
            return Color(red: 167.0 / 255.0, green: 139.0 / 255.0, blue: 250.0 / 255.0)
        case .completed:
            return Color(red: 34.0 / 255.0, green: 197.0 / 255.0, blue: 94.0 / 255.0)
        case .paused:
            return Color(red: 245.0 / 255.0, green: 158.0 / 255.0, blue: 11.0 / 255.0)
        case .dropped:
            return Color(red: 239.0 / 255.0, green: 68.0 / 255.0, blue: 68.0 / 255.0)
        }
    }
}

struct StatusBadge: View {
    let status: MangaStatus

    var body: some View {
        HStack(spacing: 4) {
            Circle()
                .fill(status.color)
                .frame(width: 5, height: 5)
            Text(status.label)
                .font(.system(size: 10, weight: .semibold))
                .lineLimit(1)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .foregroundStyle(.white)
        .background(status.color.opacity(0.34), in: Capsule())
        .overlay {
            Capsule().stroke(status.color.opacity(0.55), lineWidth: 1)
        }
        .background(.ultraThinMaterial, in: Capsule())
    }
}

struct MangaCard: View {
    @EnvironmentObject private var library: LibraryStore
    let manga: Manga

    private var accent: Color {
        Color(hex: library.settings.accent) ?? .red
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack(alignment: .bottom) {
                NavigationLink {
                    MangaDetailView(mangaID: manga.id)
                } label: {
                    ZStack(alignment: .bottom) {
                        RemoteImage(url: library.coverURL(for: manga), aspectRatio: 2 / 3)

                        LinearGradient(
                            colors: [.clear, .black.opacity(0.82)],
                            startPoint: .center,
                            endPoint: .bottom
                        )
                        .allowsHitTesting(false)

                        if manga.progress > 0 {
                            VStack {
                                Spacer()
                                HStack(spacing: 6) {
                                    Capsule()
                                        .fill(.white.opacity(0.22))
                                        .frame(height: 4)
                                        .overlay(alignment: .leading) {
                                            GeometryReader { proxy in
                                                Capsule()
                                                    .fill(accent)
                                                    .frame(width: proxy.size.width * CGFloat(manga.progress))
                                            }
                                        }
                                    Text("\(manga.progressPercent)%")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.white.opacity(0.9))
                                        .monospacedDigit()
                                }
                                .padding(.horizontal, 9)
                                .padding(.bottom, 8)
                            }
                        }
                    }
                }
                .buttonStyle(.plain)
            }
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(.white.opacity(0.08), lineWidth: 1)
            }
            .overlay(alignment: .topLeading) {
                Button {
                    Task { await library.toggleFavorite(mangaId: manga.id) }
                } label: {
                    Image(systemName: manga.favorite ? "heart.fill" : "heart")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(manga.favorite ? Color.red : .white)
                        .padding(7)
                        .background(.black.opacity(0.46), in: Circle())
                        .overlay {
                            Circle().stroke(.white.opacity(0.12), lineWidth: 0.5)
                        }
                }
                .buttonStyle(.plain)
                .padding(8)
            }
            .overlay(alignment: .topTrailing) {
                Menu {
                    ForEach(MangaStatus.allCases) { status in
                        Button {
                            Task { await library.setStatus(mangaId: manga.id, status: status) }
                        } label: {
                            Label(
                                status.label,
                                systemImage: manga.status == status ? "checkmark.circle.fill" : "circle"
                            )
                        }
                    }
                } label: {
                    StatusBadge(status: manga.status)
                }
                .buttonStyle(.plain)
                .padding(8)
            }

            NavigationLink {
                MangaDetailView(mangaID: manga.id)
            } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(manga.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(2)
                        .foregroundStyle(.primary)

                    Text(manga.currentChapterTitle ?? "Sin empezar")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}
