export type ReadingMode = 'vertical' | 'horizontal'
export type SortBy = 'recent' | 'title'
export type SourceType = 'folder' | 'archive' | 'pdf'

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
}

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
