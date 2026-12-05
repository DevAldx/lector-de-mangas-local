import type {
  Collection,
  HistoryEntry,
  MangaStatus,
  Settings,
  SourceType
} from '../../shared/types'

export interface StoredPage {
  file: string
  width: number
  height: number
  /** Número de página (1-based) dentro del PDF de origen, si se genera bajo demanda. */
  pdfPage?: number
}

export interface StoredChapter {
  id: string
  title: string
  pages: StoredPage[]
  /** PDF de origen cuando las páginas se renderizan bajo demanda. */
  pdfPath?: string
}

export interface StoredLastRead {
  chapterId: string
  page: number
  updatedAt: number
  deviceId?: string
}

export interface StoredManga {
  id: string
  title: string
  addedAt: number
  favorite: boolean
  coverPage: string | null
  chapters: StoredChapter[]
  lastRead: StoredLastRead | null
  status: MangaStatus
  /** True cuando el estado lo eligió el usuario y no debe cambiar solo. */
  statusManual?: boolean
  sourceType: SourceType
  sourcePath: string
  /** Última modificación conocida de la fuente, para detectar capítulos nuevos. */
  sourceMtime?: number
}

export interface StoredState {
  version: 1
  mangas: StoredManga[]
  collections: Collection[]
  history: HistoryEntry[]
  settings: Settings
}
