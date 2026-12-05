import SwiftUI

struct MangaDetailView: View {
    @EnvironmentObject private var library: LibraryStore
    let mangaID: String

    private var manga: Manga? {
        library.manga(withID: mangaID)
    }

    var body: some View {
        Group {
            if let manga {
                content(for: manga)
            } else {
                VStack(spacing: 12) {
                    Image(systemName: "questionmark.folder")
                        .font(.system(size: 40, weight: .light))
                        .foregroundStyle(.secondary)
                    Text("Este manga ya no está en la biblioteca.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle(manga?.title ?? "Manga")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func content(for manga: Manga) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                header(for: manga)

                if let lastRead = manga.lastRead,
                   let chapter = manga.chapters.first(where: { $0.id == lastRead.chapterId }) {
                    NavigationLink {
                        ReaderView(mangaId: manga.id, chapterId: chapter.id)
                    } label: {
                        Label(
                            "Continuar: \(chapter.title) · página \(lastRead.page + 1)",
                            systemImage: "play.fill"
                        )
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                } else if let firstChapter = manga.chapters.first {
                    NavigationLink {
                        ReaderView(mangaId: manga.id, chapterId: firstChapter.id)
                    } label: {
                        Label("Empezar a leer", systemImage: "book")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 13)
                            .background(.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text("Capítulos")
                        .font(.headline)
                    Text(manga.chapters.count == 1 ? "1 capítulo" : "\(manga.chapters.count) capítulos")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                LazyVStack(spacing: 0) {
                    ForEach(Array(manga.chapters.enumerated()), id: \.element.id) { index, chapter in
                        chapterRow(manga: manga, chapter: chapter)
                        if index < manga.chapters.count - 1 {
                            Divider().overlay(.white.opacity(0.06))
                        }
                    }
                }
                .background(.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 12))
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 28)
        }
    }

    private func header(for manga: Manga) -> some View {
        HStack(alignment: .top, spacing: 16) {
            RemoteImage(url: library.coverURL(for: manga), aspectRatio: 2 / 3)
                .frame(width: 116)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))

            VStack(alignment: .leading, spacing: 10) {
                Text(manga.title)
                    .font(.title3.weight(.bold))
                    .fixedSize(horizontal: false, vertical: true)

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

                if let lastRead = manga.lastRead {
                    Text("Última lectura: \(lastRead.chapterTitle)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        Capsule()
                            .fill(.white.opacity(0.16))
                            .frame(height: 5)
                            .overlay(alignment: .leading) {
                                GeometryReader { proxy in
                                    Capsule()
                                        .fill(Color(hex: library.settings.accent) ?? .red)
                                        .frame(width: proxy.size.width * CGFloat(manga.progress))
                                }
                            }
                        Text("\(manga.progressPercent)%")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                } else {
                    Text("Todavía sin empezar")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                Button {
                    Task { await library.toggleFavorite(mangaId: manga.id) }
                } label: {
                    Label(
                        manga.favorite ? "Favorito" : "Añadir a favoritos",
                        systemImage: manga.favorite ? "heart.fill" : "heart"
                    )
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(.white.opacity(0.08), in: Capsule())
                }
                .buttonStyle(.plain)
                .padding(.top, 2)
            }
        }
        .padding(.top, 8)
    }

    private func chapterRow(manga: Manga, chapter: ChapterSummary) -> some View {
        let isCurrent = manga.lastRead?.chapterId == chapter.id
        return NavigationLink {
            ReaderView(mangaId: manga.id, chapterId: chapter.id)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: isCurrent ? "bookmark.fill" : "doc.text")
                    .font(.subheadline)
                    .foregroundStyle(isCurrent ? (Color(hex: library.settings.accent) ?? .red) : Color.secondary)
                    .frame(width: 20)

                VStack(alignment: .leading, spacing: 3) {
                    Text(chapter.title)
                        .font(.subheadline.weight(isCurrent ? .semibold : .regular))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(chapter.pageCount == 1 ? "1 página" : "\(chapter.pageCount) páginas")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }

                Spacer(minLength: 8)

                if isCurrent {
                    Text("Leyendo")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                }

                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
