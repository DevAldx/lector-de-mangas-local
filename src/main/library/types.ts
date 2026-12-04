import type { Collection, HistoryEntry, Settings, SourceType } from '../../shared/types'

export interface StoredPage {
  file: string
  width: number
  height: number
}

export interface StoredChapter {
  id: string
  title: string
  pages: StoredPage[]
}

export interface StoredLastRead {
  chapterId: string
  page: number
  updatedAt: number
}

export interface StoredManga {
  id: string
  title: string
  addedAt: number
  favorite: boolean
  coverPage: string | null
  chapters: StoredChapter[]
  lastRead: StoredLastRead | null
  sourceType: SourceType
  sourcePath: string
}

export interface StoredState {
  version: 1
  mangas: StoredManga[]
  collections: Collection[]
  history: HistoryEntry[]
  settings: Settings
}
