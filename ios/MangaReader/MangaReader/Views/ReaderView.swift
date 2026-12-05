import SwiftUI

struct ReaderView: View {
    @EnvironmentObject private var library: LibraryStore
    @Environment(\.dismiss) private var dismiss

    let mangaId: String
    let chapterId: String

    @State private var content: ChapterContent?
    @State private var loadError: String?
    @State private var currentPage = 0
    @State private var controlsVisible = true
    @State private var saveTask: Task<Void, Never>?
    @State private var scrollTarget: Int?
    @State private var restoredPosition = false

    private var readingMode: ReadingMode {
        library.settings.readingMode
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let content, !content.pages.isEmpty {
                pagesView(content)
            } else if let loadError {
                errorView(loadError)
            } else {
                ProgressView("Cargando capítulo…")
                    .tint(.white)
                    .foregroundStyle(.white)
            }

            if controlsVisible, let content, !content.pages.isEmpty {
                controls(content)
                    .transition(.opacity)
            }
        }
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .navigationBar)
        .statusBarHidden(!controlsVisible)
        .task {
            await loadChapter()
        }
        .onDisappear {
            saveTask?.cancel()
            if let content, !content.pages.isEmpty {
                let page = currentPage
                Task { await library.saveProgress(mangaId: mangaId, chapterId: chapterId, page: page) }
            }
        }
    }

    @ViewBuilder
    private func pagesView(_ content: ChapterContent) -> some View {
        if readingMode == .horizontal {
            TabView(selection: $currentPage) {
                ForEach(content.pages.indices, id: \.self) { index in
                    pageView(content, index: index)
                        .tag(index)
                        .onTapGesture {
                            toggleControls()
                        }
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .onChange(of: currentPage) { page in
                scheduleSave(page)
            }
        } else {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(content.pages.indices, id: \.self) { index in
                            pageView(content, index: index)
                                .id(index)
                                .onAppear {
                                    guard currentPage != index else { return }
                                    currentPage = index
                                    scheduleSave(index)
                                }
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .onAppear {
                    guard currentPage > 0 else { return }
                    let target = currentPage
                    DispatchQueue.main.async {
                        proxy.scrollTo(target, anchor: .top)
                    }
                }
                .onChange(of: scrollTarget) { target in
                    guard let target else { return }
                    withAnimation(.easeOut(duration: 0.2)) {
                        proxy.scrollTo(target, anchor: .top)
                    }
                    scrollTarget = nil
                }
            }
            .onTapGesture {
                toggleControls()
            }
        }
    }

    private func pageView(_ content: ChapterContent, index: Int) -> some View {
        PageImageView(
            url: library.pageURL(mangaId: mangaId, chapterId: chapterId, index: index),
            aspectRatio: CGFloat(content.pages[index].aspectRatio)
        )
        .frame(maxWidth: .infinity, maxHeight: readingMode == .horizontal ? .infinity : nil)
    }

    private func controls(_ content: ChapterContent) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "chevron.left")
                        .font(.headline)
                        .frame(width: 38, height: 38)
                        .background(.black.opacity(0.35), in: Circle())
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(content.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    Text("Capítulo \(content.chapterIndex + 1) de \(content.chapterCount)")
                        .font(.caption2)
                        .foregroundStyle(.white.opacity(0.7))
                }

                Spacer()

                Text("\(currentPage + 1) / \(content.pages.count)")
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(.black.opacity(0.35), in: Capsule())
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 14)
            .padding(.top, 8)
            .padding(.bottom, 26)
            .background(
                LinearGradient(
                    colors: [.black.opacity(0.9), .black.opacity(0.35), .clear],
                    startPoint: .top,
                    endPoint: .bottom
                )
            )

            Spacer()

            VStack(spacing: 10) {
                if content.pages.count > 1 {
                    Slider(
                        value: Binding(
                            get: { Double(currentPage) },
                            set: { setPage(Int($0.rounded())) }
                        ),
                        in: 0...Double(content.pages.count - 1),
                        step: 1
                    )
                    .tint(.white)
                }

                HStack {
                    Button {
                        setPage(currentPage - 1)
                    } label: {
                        Label("Anterior", systemImage: "chevron.left")
                    }
                    .disabled(currentPage <= 0)

                    Spacer()

                    Button {
                        setPage(currentPage + 1)
                    } label: {
                        Label("Siguiente", systemImage: "chevron.right")
                    }
                    .disabled(currentPage >= content.pages.count - 1)
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white)
            }
            .padding(.horizontal, 22)
            .padding(.top, 28)
            .padding(.bottom, 20)
            .background(
                LinearGradient(
                    colors: [.clear, .black.opacity(0.35), .black.opacity(0.9)],
                    startPoint: .top,
                    endPoint: .bottom
                )
            )
        }
        .animation(.easeInOut(duration: 0.18), value: controlsVisible)
    }

    private func errorView(_ message: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "exclamationmark.triangle")
                .font(.system(size: 36, weight: .light))
            Text("No se pudo abrir el capítulo")
                .font(.headline)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.7))
                .multilineTextAlignment(.center)
            Button("Volver") {
                dismiss()
            }
            .padding(.top, 4)
        }
        .foregroundStyle(.white)
        .padding(28)
    }

    private func toggleControls() {
        withAnimation(.easeInOut(duration: 0.18)) {
            controlsVisible.toggle()
        }
    }

    private func setPage(_ page: Int) {
        guard let content, !content.pages.isEmpty else { return }
        let clamped = min(max(0, page), content.pages.count - 1)
        currentPage = clamped
        if readingMode == .vertical {
            scrollTarget = clamped
        }
        scheduleSave(clamped)
    }

    private func scheduleSave(_ page: Int) {
        saveTask?.cancel()
        saveTask = Task {
            try? await Task.sleep(nanoseconds: 800_000_000)
            guard !Task.isCancelled else { return }
            await library.saveProgress(mangaId: mangaId, chapterId: chapterId, page: page)
        }
    }

    private func loadChapter() async {
        guard content == nil, loadError == nil else { return }
        do {
            let loaded = try await library.chapter(mangaId: mangaId, chapterId: chapterId)
            content = loaded
            restorePosition(for: loaded)
        } catch {
            loadError = error.localizedDescription
        }
    }

    private func restorePosition(for content: ChapterContent) {
        guard !restoredPosition else { return }
        restoredPosition = true
        guard !content.pages.isEmpty else { return }

        if let lastRead = library.manga(withID: mangaId)?.lastRead,
           lastRead.chapterId == chapterId {
            currentPage = min(max(0, lastRead.page), content.pages.count - 1)
        } else {
            currentPage = 0
        }

        if readingMode == .vertical {
            scrollTarget = currentPage
        }
    }
}

private struct PageImageView: View {
    let url: URL?
    let aspectRatio: CGFloat

    var body: some View {
        AsyncImage(url: url, transaction: Transaction(animation: .easeInOut(duration: 0.15))) { phase in
            switch phase {
            case let .success(image):
                image
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failure:
                VStack(spacing: 8) {
                    Image(systemName: "photo.badge.exclamationmark")
                        .font(.title)
                    Text("No se pudo cargar esta página")
                        .font(.caption)
                }
                .foregroundStyle(.white.opacity(0.6))
                .frame(maxWidth: .infinity)
                .aspectRatio(aspectRatio, contentMode: .fit)
            case .empty:
                ZStack {
                    Color.black
                    ProgressView().tint(.white.opacity(0.7))
                }
                .frame(maxWidth: .infinity)
                .aspectRatio(aspectRatio, contentMode: .fit)
            @unknown default:
                Color.black
            }
        }
        .frame(maxWidth: .infinity)
    }
}
