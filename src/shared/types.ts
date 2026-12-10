export type ReadingMode = 'vertical' | 'horizontal'
export type SortBy = 'recent' | 'title'
export type SourceType = 'folder' | 'archive' | 'pdf'
export type MangaStatus = 'new' | 'pending' | 'reading' | 'completed' | 'paused' | 'dropped'

export interface Settings {
  accent: string
  readingMode: ReadingMode
  sortBy: SortBy
}

export interface ChapterSummary {
  id: string
  title: string
  pageCount: number
}

export interface LastRead {
  chapterId: string
  chapterTitle: string
  page: number
  pageCount: number
  updatedAt: number
  deviceId?: string
}

export interface Manga {
  id: string
  title: string
  addedAt: number
  favorite: boolean
  coverUrl: string | null
  chapters: ChapterSummary[]
  lastRead: LastRead | null
  collectionIds: string[]
  sourceType: SourceType
  status: MangaStatus
}

export interface Collection {
  id: string
  name: string
  createdAt: number
  mangaIds: string[]
}

export interface HistoryEntry {
  id: string
  mangaId: string
  chapterId: string
  page: number
  total: number
  at: number
}

export interface LibraryState {
  mangas: Manga[]
  collections: Collection[]
  history: HistoryEntry[]
  settings: Settings
  tailscaleUrl: string | null
  tailscaleActive: boolean
}

export interface PageMeta {
  width: number
  height: number
}

export interface ChapterContent {
  mangaId: string
  chapterId: string
  title: string
  chapterIndex: number
  chapterCount: number
  pages: PageMeta[]
}

export interface ProgressUpdate {
  manga: Manga
  history: HistoryEntry
  /** False cuando una escritura remota más antigua se ignora por arbitraje. */
  applied?: boolean
}

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'error'

export interface ServerConfig {
  enabled: boolean
  port: number
  token: string
  libraryRoot: string | null
  autoScan: boolean
  deviceId: string
}

export interface ServerConfigPatch {
  enabled?: boolean
  port?: number
  autoScan?: boolean
  libraryRoot?: string | null
  token?: string
}

export interface ServerState {
  status: ServerStatus
  enabled: boolean
  port: number
  urls: string[]
  clients: number
  error: string | null
  libraryRoot: string | null
  autoScan: boolean
  token: string
  deviceId: string
  tailscaleUrl: string | null
  tailscaleActive: boolean
}

export interface LibraryScanReport {
  imported: number
  updated: number
  skipped: number
  errors: string[]
}

export type ServerEvent =
  | { type: 'hello'; state: LibraryState; server: { name: string; version: string } }
  | { type: 'progress'; update: ProgressUpdate }
  | { type: 'library'; state: LibraryState }
  | { type: 'pong'; at: number }

export interface ImportReport {
  state: LibraryState
  imported: number
  skipped: number
  errors: string[]
}

export interface WindowState {
  maximized: boolean
  fullscreen: boolean
}

export interface AppInfo {
  version: string
  platform: string
}

export type UpdateStatus =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'not-available'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  availableVersion: string | null
  progress: number
  message: string | null
  portable: boolean
  releasesUrl: string
}
