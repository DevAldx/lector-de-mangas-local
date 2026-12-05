import Foundation

enum SourceType: String, Codable {
    case folder
    case archive
    case pdf
}

enum ReadingMode: String, Codable {
    case vertical
    case horizontal
}

enum SortBy: String, Codable {
    case recent
    case title
}

struct ReaderSettings: Codable, Equatable {
    var accent: String
    var readingMode: ReadingMode
    var sortBy: SortBy

    static let `default` = ReaderSettings(
        accent: "#8b7cf6",
        readingMode: .vertical,
        sortBy: .recent
    )
}

struct ChapterSummary: Codable, Identifiable, Hashable {
    let id: String
    let title: String
    let pageCount: Int
}

struct LastRead: Codable, Hashable {
    let chapterId: String
    let chapterTitle: String
    let page: Int
    let pageCount: Int
    let updatedAt: Int64
    let deviceId: String?
}

struct Manga: Codable, Identifiable, Hashable {
    let id: String
    let title: String
    let addedAt: Int64
    let favorite: Bool
    let coverUrl: String?
    let chapters: [ChapterSummary]
    let lastRead: LastRead?
    let collectionIds: [String]
    let sourceType: SourceType

    var progress: Double {
        guard let lastRead, lastRead.pageCount > 0 else { return 0 }
        return min(1, max(0, Double(lastRead.page + 1) / Double(lastRead.pageCount)))
    }

    var currentChapterTitle: String? {
        lastRead?.chapterTitle
    }
}

struct MangaCollection: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let createdAt: Int64
    let mangaIds: [String]
}

struct HistoryEntry: Codable, Identifiable, Hashable {
    let id: String
    let mangaId: String
    let chapterId: String
    let page: Int
    let total: Int
    let at: Int64
}

struct LibraryState: Codable, Equatable {
    var mangas: [Manga]
    var collections: [MangaCollection]
    var history: [HistoryEntry]
    var settings: ReaderSettings
}

struct PageMeta: Codable, Hashable {
    let width: Int
    let height: Int

    var aspectRatio: Double {
        guard width > 0, height > 0 else { return 0.7 }
        return Double(width) / Double(height)
    }
}

struct ChapterContent: Codable, Identifiable, Hashable {
    var id: String { chapterId }
    let mangaId: String
    let chapterId: String
    let title: String
    let chapterIndex: Int
    let chapterCount: Int
    let pages: [PageMeta]
}

struct ProgressUpdate: Decodable {
    let manga: Manga
    let history: HistoryEntry
    let applied: Bool?
}

struct ServerDetails: Codable, Equatable {
    let name: String
    let version: String
}

struct HealthResponse: Codable, Equatable {
    let ok: Bool
    let name: String
    let version: String
}

struct ScanReport: Codable, Equatable {
    let imported: Int
    let updated: Int
    let skipped: Int
    let errors: [String]
}

enum ServerEvent: Decodable {
    case hello(state: LibraryState, server: ServerDetails)
    case progress(ProgressUpdate)
    case library(LibraryState)
    case pong(at: Int64)
    case unknown

    private enum CodingKeys: String, CodingKey {
        case type
        case state
        case server
        case update
        case at
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(String.self, forKey: .type) {
        case "hello":
            self = .hello(
                state: try container.decode(LibraryState.self, forKey: .state),
                server: try container.decode(ServerDetails.self, forKey: .server)
            )
        case "progress":
            self = .progress(try container.decode(ProgressUpdate.self, forKey: .update))
        case "library":
            self = .library(try container.decode(LibraryState.self, forKey: .state))
        case "pong":
            self = .pong(at: try container.decode(Int64.self, forKey: .at))
        default:
            self = .unknown
        }
    }
}
