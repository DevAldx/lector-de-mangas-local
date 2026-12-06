import type {
  AppInfo,
  ChapterContent,
  ImportReport,
  LibraryScanReport,
  LibraryState,
  Manga,
  MangaStatus,
  ProgressUpdate,
  ServerConfigPatch,
  ServerEvent,
  ServerState,
  Settings,
  UpdateState,
  WindowState
} from './types'

export interface MangaAPI {
  getAppInfo(): Promise<AppInfo>
  getState(): Promise<LibraryState>
  importArchives(): Promise<ImportReport>
  importPdfs(): Promise<ImportReport>
  importFolders(): Promise<ImportReport>
  importPaths(paths: string[]): Promise<ImportReport>
  removeManga(id: string): Promise<LibraryState>
  toggleFavorite(id: string): Promise<LibraryState>
  setMangaStatus(id: string, status: MangaStatus): Promise<LibraryState>
  createCollection(name: string): Promise<LibraryState>
  deleteCollection(id: string): Promise<LibraryState>
  setMangaCollections(mangaId: string, collectionIds: string[]): Promise<LibraryState>
  saveProgress(mangaId: string, chapterId: string, page: number): Promise<ProgressUpdate>
  getChapter(mangaId: string, chapterId: string): Promise<ChapterContent>
  updateSettings(patch: Partial<Settings>): Promise<Settings>
  getWindowState(): Promise<WindowState>
  setFullscreen(value: boolean): Promise<void>
  minimize(): void
  toggleMaximize(): void
  closeWindow(): void
  onWindowState(callback: (state: WindowState) => void): () => void
  getUpdateState(): Promise<UpdateState>
  checkForUpdates(): Promise<UpdateState>
  downloadUpdate(): Promise<UpdateState>
  clearUpdateCache(): Promise<void>
  installUpdate(): void
  openReleasesPage(): Promise<void>
  onUpdateState(callback: (state: UpdateState) => void): () => void
  getServerState(): Promise<ServerState>
  startServer(): Promise<ServerState>
  stopServer(): Promise<ServerState>
  updateServerConfig(patch: ServerConfigPatch): Promise<ServerState>
  rotateServerToken(): Promise<ServerState>
  chooseServerLibraryRoot(): Promise<ServerState | null>
  clearServerLibraryRoot(): Promise<ServerState>
  rescanServerLibrary(): Promise<LibraryScanReport>
  onServerState(callback: (state: ServerState) => void): () => void
  onLibraryChanged(callback: (state: LibraryState) => void): () => void
  onProgress(callback: (update: ProgressUpdate) => void): () => void
}

export const DEFAULT_SETTINGS: Settings = {
  accent: '#8b7cf6',
  readingMode: 'vertical',
  sortBy: 'recent'
}

export const ACCENT_PRESETS = [
  '#8b7cf6',
  '#5b9dff',
  '#2dd4bf',
  '#4ade80',
  '#f5b942',
  '#fb7185',
  '#f07178',
  '#d4d4dc'
] as const

export const MANGA_STATUSES: readonly MangaStatus[] = [
  'new',
  'pending',
  'reading',
  'completed',
  'paused',
  'dropped'
]

export const MANGA_STATUS_LABELS: Record<MangaStatus, string> = {
  new: 'Nuevo',
  pending: 'Pendiente',
  reading: 'Leyendo',
  completed: 'Completado',
  paused: 'En pausa',
  dropped: 'Abandonado'
}

export function isMangaStatus(value: unknown): value is MangaStatus {
  return (
    value === 'new' ||
    value === 'pending' ||
    value === 'reading' ||
    value === 'completed' ||
    value === 'paused' ||
    value === 'dropped'
  )
}

export function isReadingMode(value: unknown): value is Settings['readingMode'] {
  return value === 'vertical' || value === 'horizontal'
}

export function isSortBy(value: unknown): value is Settings['sortBy'] {
  return value === 'recent' || value === 'title'
}

export function normalizeAccent(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : null
}

export type {
  AppInfo,
  ChapterContent,
  ImportReport,
  LibraryScanReport,
  LibraryState,
  Manga,
  MangaStatus,
  ProgressUpdate,
  ServerConfigPatch,
  ServerEvent,
  ServerState,
  Settings,
  UpdateState,
  WindowState
}
