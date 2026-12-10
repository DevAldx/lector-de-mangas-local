import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { extname, join, resolve } from 'node:path'
import {
  DEFAULT_SETTINGS,
  isMangaStatus,
  isReadingMode,
  isSortBy,
  normalizeAccent
} from '../../shared/api'
import { normalizeForSearch, prettyName } from '../../shared/text'
import type {
  ChapterContent,
  Collection,
  HistoryEntry,
  LibraryState,
  Manga,
  MangaStatus,
  ProgressUpdate,
  Settings
} from '../../shared/types'
import type {
  StoredChapter,
  StoredManga,
  StoredPage,
  StoredState
} from './types'

const HISTORY_LIMIT = 250
const SAVE_DEBOUNCE_MS = 300

export interface PageSource {
  file: string
  pdfPath: string | null
  pdfPage: number | null
}

export type LibraryChangeEvent =
  | { type: 'progress'; update: ProgressUpdate }
  | { type: 'state'; state: LibraryState }

export interface SaveProgressOptions {
  updatedAt?: number
  deviceId?: string
  /** Ignora escrituras remotas más antiguas que el progreso ya guardado. */
  onlyIfNewer?: boolean
}

export type LibraryChangeListener = (event: LibraryChangeEvent) => void

function createDefaultState(): StoredState {
  return {
    version: 1,
    mangas: [],
    collections: [],
    history: [],
    settings: { ...DEFAULT_SETTINGS }
  }
}

export function normalizeSourcePath(value: string): string {
  return resolve(value).replace(/[\\/]+$/, '').toLowerCase()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function sanitizeSettings(value: unknown): Settings {
  const raw = isRecord(value) ? value : {}
  const accent = normalizeAccent(raw.accent) ?? DEFAULT_SETTINGS.accent
  return {
    accent,
    readingMode: isReadingMode(raw.readingMode) ? raw.readingMode : DEFAULT_SETTINGS.readingMode,
    sortBy: isSortBy(raw.sortBy) ? raw.sortBy : DEFAULT_SETTINGS.sortBy
  }
}

/**
 * Estados antiguos sin `status` se migran sin perder información: si ya había
 * progreso se consideran «Leyendo»; si no, «Nuevo».
 */
function sanitizeStatus(value: unknown, hasProgress: boolean): MangaStatus {
  if (isMangaStatus(value)) return value
  return hasProgress ? 'reading' : 'new'
}

function sanitizePage(value: unknown): StoredPage | null {
  if (!isRecord(value) || typeof value.file !== 'string' || !value.file) return null
  const pdfPage =
    typeof value.pdfPage === 'number' && Number.isInteger(value.pdfPage) && value.pdfPage > 0
      ? value.pdfPage
      : undefined
  return {
    file: value.file,
    width: Math.max(1, Math.round(asNumber(value.width, 800))),
    height: Math.max(1, Math.round(asNumber(value.height, 1200))),
    ...(pdfPage ? { pdfPage } : {})
  }
}

function sanitizeChapter(value: unknown): StoredChapter | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return null
  const pages = Array.isArray(value.pages)
    ? value.pages.map(sanitizePage).filter((page): page is StoredPage => page !== null)
    : []
  if (pages.length === 0) return null
  const pdfPath =
    typeof value.pdfPath === 'string' && extname(value.pdfPath).toLowerCase() === '.pdf'
      ? value.pdfPath
      : undefined
  return {
    id: value.id,
    title: prettyName(asString(value.title, 'Capítulo')) || 'Capítulo',
    pages,
    ...(pdfPath ? { pdfPath } : {})
  }
}

function sanitizeManga(value: unknown): StoredManga | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return null
  const chapters = Array.isArray(value.chapters)
    ? value.chapters.map(sanitizeChapter).filter((chapter): chapter is StoredChapter => chapter !== null)
    : []
  if (chapters.length === 0) return null

  const chapterIds = new Set(chapters.map((chapter) => chapter.id))
  let lastRead: StoredManga['lastRead'] = null
  const storedLastRead = value.lastRead
  if (isRecord(storedLastRead) && typeof storedLastRead.chapterId === 'string') {
    const chapter = chapters.find((item) => item.id === storedLastRead.chapterId)
    if (chapter) {
      lastRead = {
        chapterId: chapter.id,
        page: Math.max(0, Math.min(chapter.pages.length - 1, Math.round(asNumber(storedLastRead.page, 0)))),
        updatedAt: asNumber(storedLastRead.updatedAt, Date.now()),
        ...(typeof storedLastRead.deviceId === 'string' && storedLastRead.deviceId
          ? { deviceId: storedLastRead.deviceId }
          : {})
      }
    }
  }

  const sourceType =
    value.sourceType === 'archive' ? 'archive' : value.sourceType === 'pdf' ? 'pdf' : 'folder'
  const sourceMtime =
    typeof value.sourceMtime === 'number' && Number.isFinite(value.sourceMtime)
      ? value.sourceMtime
      : undefined
  const coverPage =
    typeof value.coverPage === 'string' && value.coverPage
      ? value.coverPage
      : (chapters[0]?.pages[0]?.file ?? null)

  return {
    id: value.id,
    title: prettyName(asString(value.title, 'Manga sin título')) || 'Manga sin título',
    addedAt: asNumber(value.addedAt, Date.now()),
    favorite: value.favorite === true,
    coverPage,
    chapters,
    lastRead: lastRead && chapterIds.has(lastRead.chapterId) ? lastRead : null,
    status: sanitizeStatus(value.status, lastRead !== null),
    ...(value.statusManual === true ? { statusManual: true } : {}),
    sourceType,
    sourcePath: asString(value.sourcePath, ''),
    ...(sourceMtime !== undefined ? { sourceMtime } : {})
  }
}

export class LibraryStore {
  readonly dataDir: string
  readonly cacheDir: string
  private readonly stateFile: string
  private state: StoredState = createDefaultState()
  private saveTimer: NodeJS.Timeout | null = null
  private writeChain: Promise<void> = Promise.resolve()
  private readonly listeners = new Set<LibraryChangeListener>()

  constructor(dataDir: string) {
    this.dataDir = resolve(dataDir)
    this.cacheDir = join(this.dataDir, 'cache')
    this.stateFile = join(this.dataDir, 'state.json')
  }

  async load(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true })
    try {
      const raw = await readFile(this.stateFile, 'utf8')
      this.state = this.sanitize(JSON.parse(raw))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        const backup = `${this.stateFile}.corrupt-${Date.now()}`
        await rename(this.stateFile, backup).catch(() => undefined)
        console.error('No se pudo leer state.json, se creó una copia de seguridad:', error)
      }
      this.state = createDefaultState()
    }
  }

  getState(): StoredState {
    return this.state
  }

  /** Suscribe a cambios de progreso o de biblioteca. Devuelve la función para cancelar. */
  onChange(listener: LibraryChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(event: LibraryChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch (error) {
        console.error('Error en un suscriptor de la biblioteca:', error)
      }
    }
  }

  private emitState(): void {
    this.emit({ type: 'state', state: this.getPublicState() })
  }

  getPublicState(): LibraryState {
    return {
      mangas: this.state.mangas.map((manga) => this.toPublicManga(manga)),
      collections: this.state.collections.map((collection) => ({
        ...collection,
        mangaIds: [...collection.mangaIds]
      })),
      history: this.state.history.map((entry) => ({ ...entry })),
      settings: { ...this.state.settings },
      tailscaleUrl: null,
      tailscaleActive: false
    }
  }

  getPublicManga(id: string): Manga {
    return this.toPublicManga(this.requireManga(id))
  }

  getStoredManga(id: string): StoredManga | undefined {
    return this.state.mangas.find((manga) => manga.id === id)
  }

  hasSourcePath(sourcePath: string): boolean {
    return this.findMangaBySourcePath(sourcePath) !== null
  }

  findMangaBySourcePath(sourcePath: string): StoredManga | null {
    const normalized = normalizeSourcePath(sourcePath)
    return (
      this.state.mangas.find((manga) => normalizeSourcePath(manga.sourcePath) === normalized) ??
      null
    )
  }

  /**
   * Reemplaza el contenido de un manga ya importado conservando id, favorito,
   * progreso e historial de los capítulos que siguen existiendo.
   */
  async refreshManga(
    id: string,
    incoming: StoredManga
  ): Promise<{ changed: boolean; addedChapters: number }> {
    const manga = this.requireManga(id)
    if (incoming.chapters.length === 0) return { changed: false, addedChapters: 0 }

    const oldByTitle = new Map<string, StoredChapter>()
    for (const chapter of manga.chapters) {
      oldByTitle.set(normalizeForSearch(chapter.title), chapter)
    }

    const newByTitle = new Map<string, StoredChapter>()
    let addedChapters = 0
    const chapters = incoming.chapters.map((chapter) => {
      const key = normalizeForSearch(chapter.title)
      const match = oldByTitle.get(key)
      const next: StoredChapter = match ? { ...chapter, id: match.id } : chapter
      newByTitle.set(key, next)
      if (!match) addedChapters += 1
      return next
    })

    const sameChapters =
      chapters.length === manga.chapters.length &&
      chapters.every((chapter, index) => {
        const previous = manga.chapters[index]
        return (
          previous !== undefined &&
          previous.id === chapter.id &&
          previous.title === chapter.title &&
          previous.pages.length === chapter.pages.length
        )
      })
    const mtimeChanged =
      incoming.sourceMtime !== undefined && incoming.sourceMtime !== manga.sourceMtime

    if (sameChapters && !mtimeChanged) return { changed: false, addedChapters: 0 }

    let lastRead = manga.lastRead
    if (lastRead) {
      const previousChapter = manga.chapters.find((chapter) => chapter.id === lastRead?.chapterId)
      const nextChapter = previousChapter
        ? newByTitle.get(normalizeForSearch(previousChapter.title))
        : undefined
      lastRead = nextChapter
        ? {
            ...lastRead,
            chapterId: nextChapter.id,
            page: Math.max(0, Math.min(nextChapter.pages.length - 1, lastRead.page))
          }
        : null
    }

    const history: HistoryEntry[] = []
    for (const entry of this.state.history) {
      if (entry.mangaId !== id) {
        history.push(entry)
        continue
      }
      const previousChapter = manga.chapters.find((chapter) => chapter.id === entry.chapterId)
      const nextChapter = previousChapter
        ? newByTitle.get(normalizeForSearch(previousChapter.title))
        : undefined
      if (!nextChapter) continue
      history.push({
        ...entry,
        chapterId: nextChapter.id,
        total: nextChapter.pages.length,
        page: Math.max(0, Math.min(nextChapter.pages.length - 1, entry.page))
      })
    }

    manga.title = incoming.title || manga.title
    manga.chapters = chapters
    manga.coverPage = incoming.coverPage
    manga.lastRead = lastRead
    manga.sourceType = incoming.sourceType
    if (incoming.sourceMtime !== undefined) manga.sourceMtime = incoming.sourceMtime
    this.state.history = history

    await this.persist()
    this.emitState()
    return { changed: true, addedChapters }
  }

  async addMangas(mangas: StoredManga[]): Promise<void> {
    if (mangas.length === 0) return
    this.state.mangas.push(...mangas)
    await this.persist()
    this.emitState()
  }

  async removeManga(id: string): Promise<StoredManga | null> {
    const manga = this.state.mangas.find((item) => item.id === id) ?? null
    if (!manga) return null
    this.state.mangas = this.state.mangas.filter((item) => item.id !== id)
    this.state.collections = this.state.collections.map((collection) => ({
      ...collection,
      mangaIds: collection.mangaIds.filter((mangaId) => mangaId !== id)
    }))
    this.state.history = this.state.history.filter((entry) => entry.mangaId !== id)
    await this.persist()
    this.emitState()
    return manga
  }

  async toggleFavorite(id: string): Promise<Manga> {
    const manga = this.requireManga(id)
    manga.favorite = !manga.favorite
    await this.persist()
    this.emitState()
    return this.toPublicManga(manga)
  }

  async setMangaStatus(id: string, status: MangaStatus): Promise<Manga> {
    if (!isMangaStatus(status)) throw new Error('Estado de lectura no válido.')
    const manga = this.requireManga(id)
    manga.status = status
    // Un cambio explícito del usuario manda sobre las transiciones automáticas.
    manga.statusManual = true
    await this.persist()
    this.emitState()
    return this.toPublicManga(manga)
  }

  async createCollection(name: string): Promise<Collection> {
    const cleanName = prettyName(name)
    if (!cleanName) throw new Error('El nombre de la colección no puede estar vacío.')
    if (cleanName.length > 60) throw new Error('El nombre es demasiado largo (máximo 60 caracteres).')
    const normalized = normalizeForSearch(cleanName)
    if (this.state.collections.some((collection) => normalizeForSearch(collection.name) === normalized)) {
      throw new Error('Ya existe una colección con ese nombre.')
    }
    const collection: Collection = {
      id: randomUUID(),
      name: cleanName,
      createdAt: Date.now(),
      mangaIds: []
    }
    this.state.collections.push(collection)
    await this.persist()
    this.emitState()
    return collection
  }

  async deleteCollection(id: string): Promise<void> {
    this.state.collections = this.state.collections.filter((collection) => collection.id !== id)
    await this.persist()
    this.emitState()
  }

  async setMangaCollections(mangaId: string, collectionIds: string[]): Promise<void> {
    this.requireManga(mangaId)
    const selected = new Set(collectionIds)
    this.state.collections = this.state.collections.map((collection) => {
      const shouldContain = selected.has(collection.id)
      const contains = collection.mangaIds.includes(mangaId)
      if (shouldContain === contains) return collection
      return {
        ...collection,
        mangaIds: shouldContain
          ? [...collection.mangaIds, mangaId]
          : collection.mangaIds.filter((id) => id !== mangaId)
      }
    })
    await this.persist()
    this.emitState()
  }

  saveProgress(
    mangaId: string,
    chapterId: string,
    page: number,
    options: SaveProgressOptions = {}
  ): ProgressUpdate {
    const manga = this.requireManga(mangaId)
    const chapter = manga.chapters.find((item) => item.id === chapterId)
    if (!chapter) throw new Error('El capítulo ya no existe.')

    const safePage = Math.max(0, Math.min(chapter.pages.length - 1, Math.round(page)))
    const at =
      typeof options.updatedAt === 'number' && Number.isFinite(options.updatedAt)
        ? Math.max(0, Math.round(options.updatedAt))
        : Date.now()

    if (options.onlyIfNewer && manga.lastRead && manga.lastRead.updatedAt > at) {
      const current = manga.lastRead
      const currentChapter = manga.chapters.find((item) => item.id === current.chapterId)
      const existing = this.state.history.find(
        (entry) => entry.mangaId === mangaId && entry.chapterId === current.chapterId
      )
      const history: HistoryEntry =
        existing ?? {
          id: `${mangaId}:${current.chapterId}`,
          mangaId,
          chapterId: current.chapterId,
          page: current.page,
          total: currentChapter?.pages.length ?? chapter.pages.length,
          at: current.updatedAt
        }
      return { manga: this.toPublicManga(manga), history, applied: false }
    }

    if (manga.status === 'new' && manga.statusManual !== true) {
      manga.status = 'reading'
    }

    manga.lastRead = {
      chapterId,
      page: safePage,
      updatedAt: at,
      ...(options.deviceId ? { deviceId: options.deviceId } : {})
    }

    const history: HistoryEntry = {
      id: `${mangaId}:${chapterId}`,
      mangaId,
      chapterId,
      page: safePage,
      total: chapter.pages.length,
      at
    }
    this.state.history = [
      history,
      ...this.state.history.filter((entry) => entry.id !== history.id)
    ].slice(0, HISTORY_LIMIT)

    this.scheduleSave()
    const update: ProgressUpdate = { manga: this.toPublicManga(manga), history, applied: true }
    this.emit({ type: 'progress', update })
    return update
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const next: Settings = { ...this.state.settings }
    if (patch.accent !== undefined) {
      const accent = normalizeAccent(patch.accent)
      if (!accent) throw new Error('Color de acento no válido.')
      next.accent = accent
    }
    if (patch.readingMode !== undefined) {
      if (!isReadingMode(patch.readingMode)) throw new Error('Modo de lectura no válido.')
      next.readingMode = patch.readingMode
    }
    if (patch.sortBy !== undefined) {
      if (!isSortBy(patch.sortBy)) throw new Error('Orden no válido.')
      next.sortBy = patch.sortBy
    }
    this.state.settings = next
    await this.persist()
    this.emitState()
    return { ...next }
  }

  getChapterContent(mangaId: string, chapterId: string): ChapterContent {
    const manga = this.requireManga(mangaId)
    const index = manga.chapters.findIndex((chapter) => chapter.id === chapterId)
    if (index < 0) throw new Error('El capítulo ya no existe.')
    const chapter = manga.chapters[index]
    return {
      mangaId,
      chapterId,
      title: chapter.title,
      chapterIndex: index,
      chapterCount: manga.chapters.length,
      pages: chapter.pages.map((page) => ({ width: page.width, height: page.height }))
    }
  }

  getPageSource(mangaId: string, chapterId: string, index: number): PageSource | null {
    const manga = this.state.mangas.find((item) => item.id === mangaId)
    const chapter = manga?.chapters.find((item) => item.id === chapterId)
    if (!chapter || !Number.isInteger(index)) return null
    const page = chapter.pages[index]
    if (!page) return null
    return {
      file: page.file,
      pdfPath: chapter.pdfPath ?? null,
      pdfPage: page.pdfPage ?? null
    }
  }

  getCoverSource(mangaId: string): PageSource | null {
    const manga = this.state.mangas.find((item) => item.id === mangaId)
    if (!manga?.coverPage) return null
    for (const chapter of manga.chapters) {
      const page = chapter.pages.find((item) => item.file === manga.coverPage)
      if (page) {
        return {
          file: page.file,
          pdfPath: chapter.pdfPath ?? null,
          pdfPage: page.pdfPage ?? null
        }
      }
    }
    return { file: manga.coverPage, pdfPath: null, pdfPage: null }
  }

  getPageFile(mangaId: string, chapterId: string, index: number): string | null {
    return this.getPageSource(mangaId, chapterId, index)?.file ?? null
  }

  getCoverFile(mangaId: string): string | null {
    return this.getCoverSource(mangaId)?.file ?? null
  }

  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    await this.enqueuePersist()
  }

  flushSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    try {
      mkdirSync(this.dataDir, { recursive: true })
      const tmp = `${this.stateFile}.tmp`
      writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8')
      try {
        renameSync(tmp, this.stateFile)
      } catch {
        rmSync(this.stateFile, { force: true })
        renameSync(tmp, this.stateFile)
      }
    } catch (error) {
      console.error('No se pudo guardar la biblioteca al cerrar:', error)
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.enqueuePersist().catch((error) => {
        console.error('No se pudo guardar la biblioteca:', error)
      })
    }, SAVE_DEBOUNCE_MS)
  }

  private async persist(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    await this.enqueuePersist()
  }

  private enqueuePersist(): Promise<void> {
    const run = async (): Promise<void> => {
      const snapshot = JSON.stringify(this.state, null, 2)
      await mkdir(this.dataDir, { recursive: true })
      const tmp = `${this.stateFile}.tmp`
      await writeFile(tmp, snapshot, 'utf8')
      try {
        await rename(tmp, this.stateFile)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EEXIST' || code === 'EPERM') {
          await rm(this.stateFile, { force: true })
          await rename(tmp, this.stateFile)
        } else {
          throw error
        }
      }
    }
    const next = this.writeChain.then(run, run)
    this.writeChain = next.catch(() => undefined)
    return next
  }

  private requireManga(id: string): StoredManga {
    const manga = this.state.mangas.find((item) => item.id === id)
    if (!manga) throw new Error('El manga ya no está en la biblioteca.')
    return manga
  }

  private toPublicManga(manga: StoredManga): Manga {
    const chapter = manga.lastRead
      ? manga.chapters.find((item) => item.id === manga.lastRead?.chapterId)
      : undefined
    const lastRead = manga.lastRead && chapter
      ? {
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          page: Math.max(0, Math.min(chapter.pages.length - 1, manga.lastRead.page)),
          pageCount: chapter.pages.length,
          updatedAt: manga.lastRead.updatedAt,
          ...(manga.lastRead.deviceId ? { deviceId: manga.lastRead.deviceId } : {})
        }
      : null

    return {
      id: manga.id,
      title: manga.title,
      addedAt: manga.addedAt,
      favorite: manga.favorite,
      coverUrl: manga.coverPage ? `mreader://cover/${manga.id}` : null,
      chapters: manga.chapters.map((item) => ({
        id: item.id,
        title: item.title,
        pageCount: item.pages.length
      })),
      lastRead,
      collectionIds: this.state.collections
        .filter((collection) => collection.mangaIds.includes(manga.id))
        .map((collection) => collection.id),
      sourceType: manga.sourceType,
      status: manga.status
    }
  }

  private sanitize(raw: unknown): StoredState {
    const data = isRecord(raw) ? raw : {}
    const settings = sanitizeSettings(data.settings)

    const seenMangaIds = new Set<string>()
    const mangas: StoredManga[] = []
    if (Array.isArray(data.mangas)) {
      for (const entry of data.mangas) {
        const manga = sanitizeManga(entry)
        if (!manga || seenMangaIds.has(manga.id)) continue
        seenMangaIds.add(manga.id)
        mangas.push(manga)
      }
    }

    const collections: Collection[] = []
    if (Array.isArray(data.collections)) {
      const seenCollectionIds = new Set<string>()
      for (const entry of data.collections) {
        if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string') continue
        if (seenCollectionIds.has(entry.id)) continue
        const name = prettyName(entry.name)
        if (!name) continue
        seenCollectionIds.add(entry.id)
        collections.push({
          id: entry.id,
          name,
          createdAt: asNumber(entry.createdAt, Date.now()),
          mangaIds: Array.isArray(entry.mangaIds)
            ? Array.from(new Set(entry.mangaIds.filter((id): id is string => typeof id === 'string' && seenMangaIds.has(id))))
            : []
        })
      }
    }

    const historyById = new Map<string, HistoryEntry>()
    if (Array.isArray(data.history)) {
      for (const entry of data.history) {
        if (!isRecord(entry)) continue
        if (typeof entry.mangaId !== 'string' || typeof entry.chapterId !== 'string') continue
        const manga = mangas.find((item) => item.id === entry.mangaId)
        const chapter = manga?.chapters.find((item) => item.id === entry.chapterId)
        if (!manga || !chapter) continue
        const item: HistoryEntry = {
          id: `${manga.id}:${chapter.id}`,
          mangaId: manga.id,
          chapterId: chapter.id,
          page: Math.max(0, Math.min(chapter.pages.length - 1, Math.round(asNumber(entry.page, 0)))),
          total: chapter.pages.length,
          at: asNumber(entry.at, 0)
        }
        const existing = historyById.get(item.id)
        if (!existing || existing.at < item.at) historyById.set(item.id, item)
      }
    }

    const history = Array.from(historyById.values())
      .sort((a, b) => b.at - a.at)
      .slice(0, HISTORY_LIMIT)

    return { version: 1, mangas, collections, history, settings }
  }
}
