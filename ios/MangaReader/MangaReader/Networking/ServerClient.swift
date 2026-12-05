import Foundation

struct ServerConfiguration: Codable, Equatable {
    var baseURL: String
    var token: String
    var deviceId: String

    static let storageKey = "mangaReader.server.configuration"

    init(baseURL: String, token: String, deviceId: String = UUID().uuidString) {
        self.baseURL = baseURL
        self.token = token
        self.deviceId = deviceId
    }

    private enum CodingKeys: String, CodingKey {
        case baseURL
        case token
        case deviceId
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        baseURL = try container.decode(String.self, forKey: .baseURL)
        token = try container.decode(String.self, forKey: .token)
        deviceId = try container.decodeIfPresent(String.self, forKey: .deviceId) ?? UUID().uuidString
    }

    var normalizedURL: URL? {
        Self.normalize(baseURL)
    }

    static func normalize(_ rawValue: String) -> URL? {
        var text = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if !text.contains("://") {
            text = "http://\(text)"
        }
        while text.hasSuffix("/") {
            text.removeLast()
        }
        guard
            let components = URLComponents(string: text),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return nil
        }
        return components.url
    }

    static func load() -> ServerConfiguration? {
        guard let data = UserDefaults.standard.data(forKey: storageKey) else { return nil }
        return try? JSONDecoder().decode(ServerConfiguration.self, from: data)
    }

    func save() {
        guard let data = try? JSONEncoder().encode(self) else { return }
        UserDefaults.standard.set(data, forKey: Self.storageKey)
    }

    static func clear() {
        UserDefaults.standard.removeObject(forKey: storageKey)
    }
}

enum ServerAPIError: LocalizedError {
    case invalidConfiguration
    case unauthorized
    case http(status: Int, message: String)
    case invalidResponse
    case decoding
    case transport(String)

    var errorDescription: String? {
        switch self {
        case .invalidConfiguration:
            return "La dirección del servidor no es válida. Usa algo como 192.168.1.20:47821."
        case .unauthorized:
            return "El token no es válido o ha cambiado en el PC."
        case let .http(status, message):
            return message.isEmpty ? "El servidor respondió con el código \(status)." : message
        case .invalidResponse:
            return "El servidor devolvió una respuesta inesperada."
        case .decoding:
            return "No se pudo leer la respuesta del servidor. Comprueba que la app del PC está actualizada."
        case let .transport(message):
            return message
        }
    }
}

struct ServerClient {
    let baseURL: URL
    let token: String
    let deviceId: String

    init(configuration: ServerConfiguration) throws {
        guard let url = configuration.normalizedURL else {
            throw ServerAPIError.invalidConfiguration
        }
        baseURL = url
        token = configuration.token.trimmingCharacters(in: .whitespacesAndNewlines)
        deviceId = configuration.deviceId
    }

    func health() async throws -> HealthResponse {
        try await get("api/health")
    }

    func state() async throws -> LibraryState {
        try await get("api/state")
    }

    func manga(id: String) async throws -> Manga {
        try await get("api/manga/\(escaped(id))")
    }

    func chapter(mangaId: String, chapterId: String) async throws -> ChapterContent {
        try await get("api/chapter/\(escaped(mangaId))/\(escaped(chapterId))")
    }

    func toggleFavorite(mangaId: String) async throws -> LibraryState {
        try await send("api/favorite/\(escaped(mangaId))", method: "POST")
    }

    func setStatus(mangaId: String, status: MangaStatus) async throws -> Manga {
        let body = try JSONEncoder().encode(StatusRequest(status: status))
        return try await send("api/manga/\(escaped(mangaId))/status", method: "PUT", body: body)
    }

    func updateSettings(_ settings: ReaderSettings) async throws -> ReaderSettings {
        let body = try JSONEncoder().encode(settings)
        return try await send("api/settings", method: "PUT", body: body)
    }

    func saveProgress(
        mangaId: String,
        chapterId: String,
        page: Int,
        updatedAt: Int64
    ) async throws -> ProgressUpdate {
        let payload = ProgressRequest(
            mangaId: mangaId,
            chapterId: chapterId,
            page: page,
            updatedAt: updatedAt,
            deviceId: deviceId
        )
        return try await send("api/progress", method: "POST", body: try JSONEncoder().encode(payload))
    }

    func scan() async throws -> ScanReport {
        try await send("api/scan", method: "POST")
    }

    func createCollection(name: String) async throws -> LibraryState {
        let body = try JSONEncoder().encode(CollectionRequest(name: name))
        return try await send("api/collections", method: "POST", body: body)
    }

    func deleteCollection(id: String) async throws -> LibraryState {
        try await send("api/collections/\(escaped(id))", method: "DELETE")
    }

    func setCollections(mangaId: String, collectionIds: [String]) async throws -> LibraryState {
        let body = try JSONEncoder().encode(MangaCollectionsRequest(collectionIds: collectionIds))
        return try await send("api/manga/\(escaped(mangaId))/collections", method: "PUT", body: body)
    }

    func imageURL(path: String) -> URL? {
        url(path: path, authenticatedWithQuery: true)
    }

    func pageURL(mangaId: String, chapterId: String, index: Int) -> URL? {
        imageURL(path: "api/page/\(escaped(mangaId))/\(escaped(chapterId))/\(index)")
    }

    func websocketURL() -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        components.scheme = components.scheme == "https" ? "wss" : "ws"
        components.path = "/ws"
        components.queryItems = [URLQueryItem(name: "token", value: token)]
        return components.url
    }

    private func get<T: Decodable>(_ path: String) async throws -> T {
        try await send(path, method: "GET")
    }

    private func send<T: Decodable>(
        _ path: String,
        method: String,
        body: Data? = nil
    ) async throws -> T {
        guard let url = url(path: path, authenticatedWithQuery: false) else {
            throw ServerAPIError.invalidConfiguration
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 20
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw ServerAPIError.transport(error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw ServerAPIError.invalidResponse
        }
        guard (200...299).contains(http.statusCode) else {
            if http.statusCode == 401 || http.statusCode == 403 {
                throw ServerAPIError.unauthorized
            }
            throw ServerAPIError.http(
                status: http.statusCode,
                message: Self.errorMessage(from: data)
            )
        }

        guard !data.isEmpty else {
            throw ServerAPIError.invalidResponse
        }

        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw ServerAPIError.decoding
        }
    }

    private func url(path: String, authenticatedWithQuery: Bool) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        let basePath = components.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let cleanPath = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let joined = [basePath, cleanPath].filter { !$0.isEmpty }.joined(separator: "/")
        components.path = "/\(joined)"
        if authenticatedWithQuery {
            components.queryItems = [URLQueryItem(name: "token", value: token)]
        }
        return components.url
    }

    private func escaped(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? value
    }

    private static func errorMessage(from data: Data) -> String {
        guard
            let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let message = object["error"] as? String
        else {
            return ""
        }
        return message
    }
}

private struct ProgressRequest: Encodable {
    let mangaId: String
    let chapterId: String
    let page: Int
    let updatedAt: Int64
    let deviceId: String
}

private struct CollectionRequest: Encodable {
    let name: String
}

private struct StatusRequest: Encodable {
    let status: MangaStatus
}

private struct MangaCollectionsRequest: Encodable {
    let collectionIds: [String]
}
