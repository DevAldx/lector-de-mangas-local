import SwiftUI

struct LibraryView: View {
    @EnvironmentObject private var library: LibraryStore
    @Binding var showSettings: Bool
    @State private var searchText = ""

    private var displayedMangas: [Manga] {
        var list = library.mangas
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !query.isEmpty {
            list = list.filter { $0.title.localizedCaseInsensitiveContains(query) }
        }

        list.sort { left, right in
            switch library.settings.sortBy {
            case .title:
                return left.title.localizedStandardCompare(right.title) == .orderedAscending
            case .recent:
                let leftDate = left.lastRead?.updatedAt ?? 0
                let rightDate = right.lastRead?.updatedAt ?? 0
                if leftDate != rightDate {
                    return leftDate > rightDate
                }
                return left.addedAt > right.addedAt
            }
        }
        return list
    }

    var body: some View {
        ScrollView {
            if library.configuration == nil {
                emptyState(
                    icon: "server.rack",
                    title: "Conecta con tu PC",
                    message: "Abre Ajustes → Servidor local en la app de PC y copia aquí la dirección de la red y el token."
                )
            } else if library.mangas.isEmpty, case .connecting = library.status {
                ProgressView("Cargando biblioteca…")
                    .padding(.top, 80)
            } else if library.mangas.isEmpty {
                emptyState(
                    icon: "books.vertical",
                    title: "La biblioteca está vacía",
                    message: "Añade mangas desde la app del PC y vuelve a actualizar."
                )
            } else if displayedMangas.isEmpty {
                emptyState(
                    icon: "magnifyingglass",
                    title: "Sin resultados",
                    message: "No hay ningún manga que coincida con «\(searchText)»."
                )
            } else {
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 142), spacing: 16)],
                    spacing: 22
                ) {
                    ForEach(displayedMangas) { manga in
                        NavigationLink {
                            MangaDetailView(mangaID: manga.id)
                        } label: {
                            MangaCard(manga: manga)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 24)
            }
        }
        .navigationTitle("Biblioteca")
        .navigationBarTitleDisplayMode(.large)
        .searchable(text: $searchText, prompt: "Buscar manga")
        .refreshable {
            await library.refresh()
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarLeading) {
                Button {
                    showSettings = true
                } label: {
                    ConnectionPill(status: library.status)
                }
                .buttonStyle(.plain)
            }

            ToolbarItem(placement: .navigationBarTrailing) {
                Menu {
                    Button {
                        setSort(.recent)
                    } label: {
                        Label("Última lectura", systemImage: "clock")
                    }
                    Button {
                        setSort(.title)
                    } label: {
                        Label("Título", systemImage: "textformat.abc")
                    }
                } label: {
                    Image(systemName: "arrow.up.arrow.down")
                }
            }

            ToolbarItem(placement: .navigationBarTrailing) {
                Button {
                    Task { await library.refresh() }
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .disabled(library.status == .connecting)
            }
        }
    }

    private func setSort(_ sort: SortBy) {
        var settings = library.settings
        settings.sortBy = sort
        Task { await library.setSettings(settings) }
    }

    private func emptyState(icon: String, title: String, message: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 44, weight: .light))
                .foregroundStyle(.secondary)
            Text(title)
                .font(.title3.weight(.semibold))
            Text(message)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button {
                showSettings = true
            } label: {
                Label("Abrir ajustes", systemImage: "gearshape")
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.white.opacity(0.1), in: Capsule())
            }
            .buttonStyle(.plain)
            .padding(.top, 4)
        }
        .padding(.horizontal, 32)
        .padding(.top, 80)
        .frame(maxWidth: .infinity)
    }
}
