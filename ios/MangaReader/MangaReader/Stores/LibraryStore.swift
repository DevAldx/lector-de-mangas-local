import Foundation

enum ConnectionStatus: Equatable {
    case disconnected
    case connecting
    case connected
    case error(String)

    var isConnected: Bool {
        if case .connected = self { return true }
        return false
    }

    var label: String {
        switch self {
        case .disconnected:
            return "Sin conexión"
        case .connecting:
            return "Conectando…"
        case .connected:
            return "Conectado"
        case let .error(message):
            return message
        }
    }
}

@MainActor
final class LibraryStore: ObservableObject {
    @Published private(set) var state: LibraryState?
    @Published private(set) var configuration: ServerConfiguration?
    @Published private(set) var status: ConnectionStatus = .disconnected
    @Published private(set) var serverDetails: ServerDetails?
    @Published private(set) var tailscaleUrl: String?
    @Published private(set) var tailscaleActive = false
    @Published var errorMessage: String?

    private var client: ServerClient?
    private var socket: URLSessionWebSocketTask?
    private var receiveTask: Task<Void, Never>?
    private var pingTask: Task<Void, Never>?
    private var reconnectTask: Task<Void, Never>?
    private var shouldReconnect = false
    private var reconnectAttempt = 0

    init() {
        configuration = ServerConfiguration.load()
    }

    // Devuelve la mejor URL disponible: Tailscale > LAN
    var preferredURL: String? {
        if tailscaleActive, let url = tailscaleUrl { return url }
        return serverDetails?.name != nil ? configuration?.baseURL : nil
    }

    // Indica si la conexión actual usa Tailscale
    var isUsingTailscale: Bool {
        tailscaleActive && tailscaleUrl != nil
    }

    var mangas: [Manga] {
        state?.mangas ?? []
    }

    var settings: ReaderSettings {
        state?.settings ?? .default
    }

    func bootstrap() async {
        guard let configuration else { return }
        await establish(configuration: configuration, persist: false)
    }

    func connect(to configuration: ServerConfiguration) async {
        reconnectTask?.cancel()
        reconnectTask = nil
        await establish(configuration: configuration, persist: true)
    }

    func disconnect(clearConfiguration: Bool = false) {
        shouldReconnect = false
        reconnectTask?.cancel()
        reconnectTask = nil
        closeSocket()
        client = nil
        status = .disconnected
        if clearConfiguration {
            configuration = nil
            state = nil
            serverDetails = nil
            ServerConfiguration.clear()
        }
    }

    func reconnectIfNeeded() {
        guard shouldReconnect, !status.isConnected else { return }
        scheduleReconnect(immediate: true)
    }

    func manga(withID id: String) -> Manga? {
        state?.mangas.first { $0.id == id }
    }

    func coverURL(for manga: Manga) -> URL? {
        guard let path = manga.coverUrl, let client else { return nil }
        return client.imageURL(path: path)
    }

    func pageURL(mangaId: String, chapterId: String, index: Int) -> URL? {
        client?.pageURL(mangaId: mangaId, chapterId: chapterId, index: index)
    }

    func chapter(mangaId: String, chapterId: String) async throws -> ChapterContent {
        guard let client else { throw ServerAPIError.invalidConfiguration }
        return try await client.chapter(mangaId: mangaId, chapterId: chapterId)
    }

    func toggleFavorite(mangaId: String) async {
        guard let client else { return }
        do {
            state = try await client.toggleFavorite(mangaId: mangaId)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func setStatus(mangaId: String, status: MangaStatus) async {
        guard let client else { return }
        let previous = manga(withID: mangaId)?.status
        if var current = state, let index = current.mangas.firstIndex(where: { $0.id == mangaId }) {
            current.mangas[index] = current.mangas[index].withStatus(status)
            state = current
        }
        do {
            let updated = try await client.setStatus(mangaId: mangaId, status: status)
            if var current = state, let index = current.mangas.firstIndex(where: { $0.id == mangaId }) {
                current.mangas[index] = updated
                state = current
            }
        } catch {
            if let previous,
               var current = state,
               let index = current.mangas.firstIndex(where: { $0.id == mangaId }) {
                current.mangas[index] = current.mangas[index].withStatus(previous)
                state = current
            }
            errorMessage = error.localizedDescription
        }
    }

    func setSettings(_ settings: ReaderSettings) async {
        guard let client else { return }
        do {
            let updated = try await client.updateSettings(settings)
            state?.settings = updated
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func scan() async throws -> ScanReport {
        guard let client else { throw ServerAPIError.invalidConfiguration }
        let report = try await client.scan()
        if report.errors.isEmpty {
            state = try await client.state()
        }
        return report
    }

    func refresh() async {
        guard let client else { return }
        do {
            state = try await client.state()
            if !status.isConnected {
                status = .connected
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func saveProgress(mangaId: String, chapterId: String, page: Int) async {
        guard let client else { return }
        let now = Int64((Date().timeIntervalSince1970 * 1000).rounded())
        do {
            let update = try await client.saveProgress(
                mangaId: mangaId,
                chapterId: chapterId,
                page: page,
                updatedAt: now
            )
            if update.applied != false {
                merge(update)
            }
        } catch {
            // El lector no debe interrumpirse por un fallo de red. El siguiente
            // cambio de página volverá a intentarlo.
        }
    }

    private func establish(configuration: ServerConfiguration, persist: Bool) async {
        closeSocket()
        shouldReconnect = false
        self.configuration = configuration
        if persist {
            configuration.save()
        }
        status = .connecting
        errorMessage = nil

        do {
            let client = try ServerClient(configuration: configuration)
            async let healthRequest = client.health()
            async let stateRequest = client.state()
            let health = try await healthRequest
            let library = try await stateRequest
            serverDetails = ServerDetails(name: health.name, version: health.version)
            self.state = library
            // Actualizar info de Tailscale desde el estado del servidor
            self.tailscaleUrl = library.tailscaleUrl
            self.tailscaleActive = library.tailscaleActive
            self.client = client
            status = .connected
            shouldReconnect = true
            reconnectAttempt = 0
            openSocket(client: client)
        } catch {
            self.client = nil
            status = .error(error.localizedDescription)
            if persist {
                errorMessage = error.localizedDescription
            }
            shouldReconnect = true
            scheduleReconnect()
        }
    }

    private func openSocket(client: ServerClient) {
        guard let url = client.websocketURL() else { return }
        let task = URLSession.shared.webSocketTask(with: url)
        socket = task
        task.resume()
        listen(on: task)
        startAppPing(on: task)
    }

    private func listen(on task: URLSessionWebSocketTask) {
        receiveTask?.cancel()
        receiveTask = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    let message = try await task.receive()
                    await self?.handle(message, from: task)
                } catch {
                    await self?.socketFailed(task, error: error)
                    return
                }
            }
        }
    }

    private func startAppPing(on task: URLSessionWebSocketTask) {
        pingTask?.cancel()
        pingTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                guard !Task.isCancelled else { return }
                do {
                    try await task.send(.string("{\"type\":\"ping\"}"))
                } catch {
                    await self?.socketFailed(task, error: error)
                    return
                }
            }
        }
    }

    private func handle(_ message: URLSessionWebSocketTask.Message, from task: URLSessionWebSocketTask) async {
        guard task === socket else { return }
        let data: Data
        switch message {
        case let .string(text):
            guard let encoded = text.data(using: .utf8) else { return }
            data = encoded
        case let .data(value):
            data = value
        @unknown default:
            return
        }

        guard let event = try? JSONDecoder().decode(ServerEvent.self, from: data) else {
            return
        }

        switch event {
        case let .hello(state, server):
            self.state = state
            self.tailscaleUrl = state.tailscaleUrl
            self.tailscaleActive = state.tailscaleActive
            serverDetails = server
            status = .connected
            shouldReconnect = true
            reconnectAttempt = 0
        case let .library(state):
            self.state = state
            self.tailscaleUrl = state.tailscaleUrl
            self.tailscaleActive = state.tailscaleActive
        case let .progress(update):
            if update.applied != false {
                merge(update)
            }
        case .pong, .unknown:
            break
        }
    }

    private func socketFailed(_ task: URLSessionWebSocketTask, error: Error) async {
        guard task === socket else { return }
        closeSocket()
        guard shouldReconnect else { return }
        status = .connecting
        scheduleReconnect()
    }

    private func scheduleReconnect(immediate: Bool = false) {
        guard shouldReconnect, configuration != nil else { return }
        reconnectTask?.cancel()
        let attempt = reconnectAttempt
        reconnectAttempt = min(reconnectAttempt + 1, 5)
        let delay: UInt64
        if immediate {
            delay = 0
        } else {
            delay = UInt64(min(30, max(1, 1 << attempt))) * 1_000_000_000
        }

        reconnectTask = Task { [weak self] in
            if delay > 0 {
                try? await Task.sleep(nanoseconds: delay)
            }
            guard !Task.isCancelled, let self, let configuration = self.configuration else { return }
            await self.establish(configuration: configuration, persist: false)
        }
    }

    private func closeSocket() {
        receiveTask?.cancel()
        receiveTask = nil
        pingTask?.cancel()
        pingTask = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
    }

    private func merge(_ update: ProgressUpdate) {
        guard var state else { return }
        if let index = state.mangas.firstIndex(where: { $0.id == update.manga.id }) {
            state.mangas[index] = update.manga
        } else {
            state.mangas.append(update.manga)
        }
        state.history.removeAll { $0.id == update.history.id }
        state.history.insert(update.history, at: 0)
        self.state = state
    }
}
