import SwiftUI

enum LibrarySection: String, CaseIterable, Identifiable {
    case library
    case favorites
    case history
    case collections

    var id: String { rawValue }

    var title: String {
        switch self {
        case .library:
            return "Biblioteca"
        case .favorites:
            return "Favoritos"
        case .history:
            return "Historial"
        case .collections:
            return "Colecciones"
        }
    }

    var icon: String {
        switch self {
        case .library:
            return "books.vertical.fill"
        case .favorites:
            return "heart.fill"
        case .history:
            return "clock.fill"
        case .collections:
            return "square.stack.fill"
        }
    }
}

struct SidebarView: View {
    @EnvironmentObject private var library: LibraryStore
    let selection: LibrarySection
    let onSelect: (LibrarySection) -> Void
    let onOpenSettings: () -> Void
    let onClose: () -> Void

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Color.black.opacity(0.45)
                    .ignoresSafeArea()
                    .onTapGesture(perform: onClose)

                VStack(alignment: .leading, spacing: 4) {
                    VStack(alignment: .leading, spacing: 3) {
                        Image(systemName: "books.vertical.fill")
                            .font(.title2)
                            .foregroundStyle(Color.accentColor)
                        Text("Manga Reader")
                            .font(.title3.weight(.bold))
                        Text(library.status.label)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 16)
                    .padding(.bottom, 18)

                    ForEach(LibrarySection.allCases) { section in
                        Button {
                            onSelect(section)
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: section.icon)
                                    .frame(width: 22)
                                Text(section.title)
                                    .font(.body.weight(.medium))
                                Spacer(minLength: 0)
                                if selection == section {
                                    Image(systemName: "chevron.right")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .foregroundStyle(selection == section ? .primary : .secondary)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 12)
                            .background(
                                selection == section ? Color.white.opacity(0.1) : Color.clear,
                                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
                            )
                        }
                        .buttonStyle(.plain)
                        .padding(.horizontal, 8)
                    }

                    Divider()
                        .overlay(.white.opacity(0.08))
                        .padding(.horizontal, 18)
                        .padding(.vertical, 8)

                    Button(action: onOpenSettings) {
                        HStack(spacing: 12) {
                            Image(systemName: "gearshape.fill")
                                .frame(width: 22)
                            Text("Ajustes")
                                .font(.body.weight(.medium))
                            Spacer(minLength: 0)
                        }
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 18)
                        .padding(.vertical, 12)
                        .background(Color.clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .padding(.horizontal, 8)

                    Spacer()

                    Text("\(library.mangas.count) mangas · v\(library.serverDetails?.version ?? "—")")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                        .padding(.horizontal, 18)
                        .padding(.bottom, 20)
                }
                .frame(width: min(310, proxy.size.width * 0.8))
                .frame(maxHeight: .infinity, alignment: .top)
                .background(.regularMaterial)
                .ignoresSafeArea()
            }
        }
    }
}

struct LibraryView: View {
    @EnvironmentObject private var library: LibraryStore
    @Binding var showSettings: Bool
    @Binding var section: LibrarySection
    let onOpenSidebar: () -> Void

    @State private var searchText = ""
    @State private var selectedCollectionId: String?

    private var collections: [MangaCollection] {
        library.state?.collections ?? []
    }

    private var displayedMangas: [Manga] {
        var list = library.mangas

        switch section {
        case .library:
            break
        case .favorites:
            list = list.filter(\.favorite)
        case .history:
            list = list.filter { $0.lastRead != nil }
        case .collections:
            if let selectedCollectionId {
                list = list.filter { $0.collectionIds.contains(selectedCollectionId) }
            }
        }

        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !query.isEmpty {
            list = list.filter { $0.title.localizedCaseInsensitiveContains(query) }
        }

        list.sort { left, right in
            if section == .history {
                return (left.lastRead?.updatedAt ?? 0) > (right.lastRead?.updatedAt ?? 0)
            }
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
                    message: "Abre Ajustes → Servidor local en la app del PC y copia aquí la dirección de la red y el token."
                )
            } else if library.mangas.isEmpty, case .connecting = library.status {
                ProgressView("Cargando biblioteca…")
                    .padding(.top, 80)
            } else if section == .collections, collections.isEmpty {
                emptyState(
                    icon: "square.stack",
                    title: "Sin colecciones",
                    message: "Crea colecciones desde la app del PC para agrupar tus mangas por temática."
                )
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
                    message: emptyMessage
                )
            } else {
                if section == .collections, !collections.isEmpty {
                    collectionChips
                }

                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 150), spacing: 22)],
                    spacing: 28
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
                .padding(.horizontal, 18)
                .padding(.top, section == .collections ? 4 : 8)
                .padding(.bottom, 28)
            }
        }
        .navigationTitle(section.title)
        .navigationBarTitleDisplayMode(.large)
        .searchable(text: $searchText, prompt: "Buscar manga")
        .refreshable {
            await library.refresh()
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarLeading) {
                HStack(spacing: 10) {
                    Button(action: onOpenSidebar) {
                        Image(systemName: "line.3.horizontal")
                            .font(.body.weight(.semibold))
                    }
                    .buttonStyle(.plain)

                    Button {
                        showSettings = true
                    } label: {
                        ConnectionPill(status: library.status)
                    }
                    .buttonStyle(.plain)
                }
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
        .simultaneousGesture(
            DragGesture(minimumDistance: 24)
                .onEnded { value in
                    guard
                        value.startLocation.x < 26,
                        value.translation.width > 70,
                        abs(value.translation.height) < 90
                    else { return }
                    onOpenSidebar()
                }
        )
        .onChange(of: section) { _ in
            if section != .collections {
                selectedCollectionId = nil
            }
        }
    }

    private var emptyMessage: String {
        if !searchText.isEmpty {
            return "No hay ningún manga que coincida con «\(searchText)»."
        }
        switch section {
        case .favorites:
            return "Marca mangas como favoritos tocando el corazón de una portada."
        case .history:
            return "Cuando empieces a leer, tus mangas aparecerán aquí ordenados por última lectura."
        case .collections:
            return "Elige una colección para ver sus mangas."
        case .library:
            return "Añade mangas desde la app del PC y vuelve a actualizar."
        }
    }

    private var collectionChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                collectionChip(title: "Todas", selected: selectedCollectionId == nil) {
                    selectedCollectionId = nil
                }
                ForEach(collections) { collection in
                    collectionChip(
                        title: collection.name,
                        selected: selectedCollectionId == collection.id
                    ) {
                        selectedCollectionId = collection.id
                    }
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 6)
        }
    }

    private func collectionChip(title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.caption.weight(.semibold))
                .lineLimit(1)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .foregroundStyle(selected ? .primary : .secondary)
                .background(
                    selected ? Color.white.opacity(0.14) : Color.white.opacity(0.05),
                    in: Capsule()
                )
                .overlay {
                    Capsule().stroke(.white.opacity(selected ? 0.18 : 0.07), lineWidth: 1)
                }
        }
        .buttonStyle(.plain)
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
