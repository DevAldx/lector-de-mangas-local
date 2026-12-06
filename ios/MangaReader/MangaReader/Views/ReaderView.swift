import SwiftUI
import UIKit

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

    @ViewBuilder
    private func pageView(_ content: ChapterContent, index: Int) -> some View {
        let aspectRatio = CGFloat(content.pages[index].aspectRatio)
        let page = PageImageView(
            url: library.pageURL(mangaId: mangaId, chapterId: chapterId, index: index)
        )
        if readingMode == .vertical {
            page
                .frame(maxWidth: .infinity)
                .aspectRatio(aspectRatio, contentMode: .fit)
        } else {
            page.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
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

private final class ZoomScrollView: UIScrollView {
    var layoutHandler: ((ZoomScrollView) -> Void)?

    override func layoutSubviews() {
        super.layoutSubviews()
        layoutHandler?(self)
    }
}

private struct PageImageView: UIViewRepresentable {
    let url: URL?

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> ZoomScrollView {
        let scrollView = ZoomScrollView()
        scrollView.backgroundColor = .black
        scrollView.contentInsetAdjustmentBehavior = .never
        scrollView.showsHorizontalScrollIndicator = false
        scrollView.showsVerticalScrollIndicator = false
        scrollView.minimumZoomScale = 1
        scrollView.maximumZoomScale = 4
        scrollView.bouncesZoom = true
        scrollView.panGestureRecognizer.isEnabled = false

        let imageView = UIImageView()
        imageView.backgroundColor = .black
        imageView.contentMode = .scaleAspectFit
        imageView.isUserInteractionEnabled = false
        scrollView.addSubview(imageView)

        let spinner = UIActivityIndicatorView(style: .medium)
        spinner.color = .white.withAlphaComponent(0.7)
        spinner.startAnimating()
        scrollView.addSubview(spinner)

        let errorLabel = UILabel()
        errorLabel.text = "No se pudo cargar esta página"
        errorLabel.font = .systemFont(ofSize: 14)
        errorLabel.textColor = .white.withAlphaComponent(0.6)
        errorLabel.textAlignment = .center
        errorLabel.numberOfLines = 0
        errorLabel.isHidden = true
        scrollView.addSubview(errorLabel)

        let coordinator = context.coordinator
        coordinator.attach(
            scrollView: scrollView,
            imageView: imageView,
            spinner: spinner,
            errorLabel: errorLabel
        )
        scrollView.layoutHandler = { [weak coordinator] scrollView in
            coordinator?.layout(scrollView)
        }

        let doubleTapGesture = UITapGestureRecognizer(
            target: coordinator,
            action: #selector(Coordinator.handleDoubleTap(_:))
        )
        doubleTapGesture.numberOfTapsRequired = 2
        doubleTapGesture.cancelsTouchesInView = false
        scrollView.addGestureRecognizer(doubleTapGesture)

        return scrollView
    }

    func updateUIView(_ scrollView: ZoomScrollView, context: Context) {
        context.coordinator.loadImage(from: url)
    }

    static func dismantleUIView(_ scrollView: ZoomScrollView, coordinator: Coordinator) {
        coordinator.cancelLoading()
    }

    final class Coordinator: NSObject, UIScrollViewDelegate {
        private final class ParentPanState {
            weak var scrollView: UIScrollView?
            let wasEnabled: Bool

            init(scrollView: UIScrollView) {
                self.scrollView = scrollView
                wasEnabled = scrollView.panGestureRecognizer.isEnabled
            }
        }

        private weak var scrollView: ZoomScrollView?
        private weak var imageView: UIImageView?
        private weak var spinner: UIActivityIndicatorView?
        private weak var errorLabel: UILabel?
        private var requestedURL: URL?
        private var hasRequestedURL = false
        private var imageBounds: CGSize = .zero
        private var imageTask: URLSessionDataTask?
        private var parentPanStates: [ParentPanState] = []
        private var isPinchActive = false

        func attach(
            scrollView: ZoomScrollView,
            imageView: UIImageView,
            spinner: UIActivityIndicatorView,
            errorLabel: UILabel
        ) {
            self.scrollView = scrollView
            self.imageView = imageView
            self.spinner = spinner
            self.errorLabel = errorLabel
            scrollView.delegate = self
        }

        func loadImage(from url: URL?) {
            guard !hasRequestedURL || requestedURL != url else { return }
            hasRequestedURL = true
            requestedURL = url
            imageTask?.cancel()
            imageTask = nil
            imageBounds = .zero
            imageView?.image = nil
            errorLabel?.isHidden = true
            spinner?.startAnimating()
            scrollView?.setZoomScale(1, animated: false)
            scrollView?.contentSize = .zero

            guard let url else {
                showLoadError()
                return
            }

            imageTask = URLSession.shared.dataTask(with: url) { [weak self] data, _, error in
                let image = error == nil ? data.flatMap { UIImage(data: $0) } : nil
                DispatchQueue.main.async {
                    guard let self, self.requestedURL == url else { return }
                    self.imageTask = nil
                    guard let image else {
                        self.showLoadError()
                        return
                    }
                    self.spinner?.stopAnimating()
                    self.errorLabel?.isHidden = true
                    self.imageView?.image = image
                    self.scrollView?.setNeedsLayout()
                    self.scrollView?.layoutIfNeeded()
                }
            }
            imageTask?.resume()
        }

        func layout(_ scrollView: ZoomScrollView) {
            refreshParentPans(in: scrollView)
            spinner?.center = CGPoint(x: scrollView.bounds.midX, y: scrollView.bounds.midY)
            errorLabel?.frame = scrollView.bounds.insetBy(dx: 24, dy: 24)

            guard
                let image = imageView?.image,
                scrollView.bounds.width > 0,
                scrollView.bounds.height > 0
            else { return }

            if imageBounds != scrollView.bounds.size {
                let previousZoom = min(max(scrollView.zoomScale, 1), scrollView.maximumZoomScale)
                scrollView.setZoomScale(1, animated: false)

                let fitScale = min(
                    scrollView.bounds.width / image.size.width,
                    scrollView.bounds.height / image.size.height
                )
                let fittedSize = CGSize(
                    width: image.size.width * fitScale,
                    height: image.size.height * fitScale
                )
                imageView?.frame = CGRect(origin: .zero, size: fittedSize)
                scrollView.contentSize = fittedSize
                imageBounds = scrollView.bounds.size
                if previousZoom > 1 {
                    scrollView.setZoomScale(previousZoom, animated: false)
                }
            }

            centerImage(in: scrollView)
            updatePanAvailability(in: scrollView)
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? {
            imageView
        }

        func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
            isPinchActive = true
            if let zoomScrollView = scrollView as? ZoomScrollView {
                refreshParentPans(in: zoomScrollView)
            }
            setParentPanning(false)
        }

        func scrollViewDidZoom(_ scrollView: UIScrollView) {
            centerImage(in: scrollView)
            updatePanAvailability(in: scrollView)
        }

        func scrollViewDidEndZooming(
            _ scrollView: UIScrollView,
            with view: UIView?,
            atScale scale: CGFloat
        ) {
            isPinchActive = false
            centerImage(in: scrollView)
            updatePanAvailability(in: scrollView)
        }

        /// Doble toque: si hay zoom, vuelve al tamaño original; si no, acerca
        /// centrando el punto tocado (el mismo punto de enfoque del pellizco).
        @objc func handleDoubleTap(_ gesture: UITapGestureRecognizer) {
            guard let scrollView, let imageView else { return }
            if scrollView.zoomScale > scrollView.minimumZoomScale + 0.01 {
                scrollView.setZoomScale(scrollView.minimumZoomScale, animated: true)
                return
            }

            let fittedWidth = imageView.bounds.width
            let fittedHeight = imageView.bounds.height
            guard fittedWidth > 0, fittedHeight > 0 else { return }

            let targetScale = min(2.5, scrollView.maximumZoomScale)
            let rectWidth = scrollView.bounds.width / targetScale
            let rectHeight = scrollView.bounds.height / targetScale
            let tapPoint = gesture.location(in: imageView)
            let origin = CGPoint(
                x: min(max(tapPoint.x - rectWidth / 2, 0), max(fittedWidth - rectWidth, 0)),
                y: min(max(tapPoint.y - rectHeight / 2, 0), max(fittedHeight - rectHeight, 0))
            )
            scrollView.zoom(
                to: CGRect(origin: origin, size: CGSize(width: rectWidth, height: rectHeight)),
                animated: true
            )
        }

        func cancelLoading() {
            imageTask?.cancel()
            imageTask = nil
            setParentPanning(true)
        }

        private func refreshParentPans(in scrollView: ZoomScrollView) {
            guard parentPanStates.isEmpty else { return }
            var ancestor = scrollView.superview
            while let view = ancestor {
                if let parentScrollView = view as? UIScrollView, parentScrollView !== scrollView {
                    parentPanStates.append(ParentPanState(scrollView: parentScrollView))
                }
                ancestor = view.superview
            }
        }

        private func setParentPanning(_ enabled: Bool) {
            for state in parentPanStates {
                guard let parentScrollView = state.scrollView else { continue }
                parentScrollView.panGestureRecognizer.isEnabled = enabled ? state.wasEnabled : false
            }
        }

        private func centerImage(in scrollView: UIScrollView) {
            let contentSize = scrollView.contentSize
            let horizontalInset = max((scrollView.bounds.width - contentSize.width) / 2, 0)
            let verticalInset = max((scrollView.bounds.height - contentSize.height) / 2, 0)
            let contentInset = UIEdgeInsets(
                top: verticalInset,
                left: horizontalInset,
                bottom: verticalInset,
                right: horizontalInset
            )
            if !UIEdgeInsetsEqualToEdgeInsets(scrollView.contentInset, contentInset) {
                scrollView.contentInset = contentInset
            }
        }

        private func updatePanAvailability(in scrollView: UIScrollView) {
            let canPan = scrollView.zoomScale > scrollView.minimumZoomScale + 0.01
            if scrollView.panGestureRecognizer.isEnabled != canPan {
                scrollView.panGestureRecognizer.isEnabled = canPan
            }
            setParentPanning(!canPan && !isPinchActive)
        }

        private func showLoadError() {
            spinner?.stopAnimating()
            errorLabel?.isHidden = false
        }
    }
}
