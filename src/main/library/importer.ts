import { open, readdir, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import { extname, join, relative, resolve, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import AdmZip from 'adm-zip'
import { imageSize } from 'image-size'
import { naturalCompare, prettyName } from '../../shared/text'
import type { StoredChapter, StoredManga, StoredPage } from './types'
import { describePdfPages, ensurePdfPage } from './pdf'
import { LibraryStore, normalizeSourcePath } from './store'

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp'])
const ARCHIVE_EXTENSIONS = new Set(['.cbz', '.zip'])
const PDF_EXTENSIONS = new Set(['.pdf'])
const HEADER_BYTES = 512 * 1024

export function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(fileName).toLowerCase())
}

export function isArchiveFile(fileName: string): boolean {
  return ARCHIVE_EXTENSIONS.has(extname(fileName).toLowerCase())
}

export function isPdfFile(fileName: string): boolean {
  return PDF_EXTENSIONS.has(extname(fileName).toLowerCase())
}

interface FolderChapterSource {
  kind: 'images'
  title: string
  images: string[]
}

interface ArchiveChapterSource {
  kind: 'archive'
  title: string
  archivePath: string
}

interface PdfChapterSource {
  kind: 'pdf'
  title: string
  pdfPath: string
}

type ChapterSource = FolderChapterSource | ArchiveChapterSource | PdfChapterSource

export interface ImportDeps {
  store: LibraryStore
  cacheDir: string
}

export interface PreparedImport {
  mangas: StoredManga[]
  updated: number
  skipped: number
  errors: string[]
}

interface ImportOptions {
  /** Relee los mangas ya importados cuando su fuente cambió. */
  refreshExisting?: boolean
}

interface BuildOptions {
  id?: string
  addedAt?: number
  sourceMtime?: number
}

function friendlyError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'Error desconocido'
}

async function readImageMeta(file: string): Promise<{ width: number; height: number }> {
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(file, 'r')
    const buffer = Buffer.alloc(HEADER_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead <= 0) return { width: 800, height: 1200 }
    const dimensions = imageSize(buffer.subarray(0, bytesRead))
    if (dimensions.width && dimensions.height) {
      return { width: dimensions.width, height: dimensions.height }
    }
  } catch {
    // Algunas imágenes no exponen sus dimensiones en la cabecera; usamos una proporción razonable.
  } finally {
    await handle?.close().catch(() => undefined)
  }
  return { width: 800, height: 1200 }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return []
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

async function collectImages(directory: string, root = directory): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }

  const images: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      images.push(...(await collectImages(fullPath, root)))
    } else if (entry.isFile() && isImageFile(entry.name)) {
      images.push(fullPath)
    }
  }

  return images.sort((a, b) => naturalCompare(relative(root, a), relative(root, b)))
}

async function collectPdfs(directory: string, root = directory): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }

  const pdfs: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      pdfs.push(...(await collectPdfs(fullPath, root)))
    } else if (entry.isFile() && isPdfFile(entry.name)) {
      pdfs.push(fullPath)
    }
  }

  return pdfs.sort((a, b) => naturalCompare(relative(root, a), relative(root, b)))
}

function pdfChapterTitle(pdfPath: string): string {
  return prettyName(basename(pdfPath, extname(pdfPath))) || 'Capítulo'
}

async function detectChapters(directory: string): Promise<ChapterSource[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    throw new Error('No se pudo leer la carpeta.')
  }

  const folders = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '__MACOSX')
    .map((entry) => join(directory, entry.name))
    .sort((a, b) => naturalCompare(a, b))

  const archives = entries
    .filter((entry) => entry.isFile() && isArchiveFile(entry.name))
    .map((entry) => join(directory, entry.name))
    .sort((a, b) => naturalCompare(a, b))

  const rootPdfs = entries
    .filter((entry) => entry.isFile() && isPdfFile(entry.name))
    .map((entry) => join(directory, entry.name))
    .sort((a, b) => naturalCompare(a, b))

  const rootImages = entries
    .filter((entry) => entry.isFile() && isImageFile(entry.name))
    .map((entry) => join(directory, entry.name))
    .sort((a, b) => naturalCompare(a, b))

  const chapters: ChapterSource[] = []

  for (const folder of folders) {
    const images = await collectImages(folder)
    if (images.length > 0) {
      chapters.push({
        kind: 'images',
        title: prettyName(basename(folder)) || 'Capítulo',
        images
      })
    } else {
      for (const pdfPath of await collectPdfs(folder)) {
        chapters.push({ kind: 'pdf', title: pdfChapterTitle(pdfPath), pdfPath })
      }
    }
  }

  for (const archive of archives) {
    chapters.push({
      kind: 'archive',
      title: prettyName(basename(archive, extname(archive))) || 'Capítulo',
      archivePath: archive
    })
  }

  for (const pdfPath of rootPdfs) {
    chapters.push({ kind: 'pdf', title: pdfChapterTitle(pdfPath), pdfPath })
  }

  if (chapters.length === 0) {
    const images = rootImages.length > 0 ? rootImages : await collectImages(directory)
    if (images.length > 0) {
      chapters.push({ kind: 'images', title: 'Capítulo 1', images })
    }
  } else if (rootImages.length > 0) {
    chapters.push({ kind: 'images', title: 'Sueltos', images: rootImages })
  }

  return chapters.sort((a, b) => naturalCompare(a.title, b.title))
}

function pageExtension(fileName: string): string {
  const extension = extname(fileName).toLowerCase()
  return IMAGE_EXTENSIONS.has(extension) ? extension : '.jpg'
}

function isSafeArchiveImage(entryName: string): boolean {
  const normalized = entryName.replace(/\\/g, '/')
  if (!normalized || normalized.endsWith('/')) return false
  const parts = normalized.split('/')
  if (parts.some((part) => part.startsWith('.') || part === '__MACOSX')) return false
  return isImageFile(normalized)
}

async function extractArchive(archivePath: string, destination: string): Promise<StoredPage[]> {
  await mkdir(destination, { recursive: true })
  try {
    const zip = new AdmZip(archivePath)
    const entries = zip
      .getEntries()
      .filter((entry) => !entry.isDirectory && isSafeArchiveImage(entry.entryName))
      .sort((a, b) => naturalCompare(a.entryName.replace(/\\/g, '/'), b.entryName.replace(/\\/g, '/')))

    if (entries.length === 0) {
      throw new Error('El archivo no contiene imágenes compatibles.')
    }

    const pages: StoredPage[] = []
    for (const [index, entry] of entries.entries()) {
      const data = entry.getData()
      if (!data || data.length === 0) continue
      let width = 800
      let height = 1200
      try {
        const dimensions = imageSize(data)
        if (dimensions.width && dimensions.height) {
          width = dimensions.width
          height = dimensions.height
        }
      } catch {
        // Mantener las dimensiones de reserva si el formato no se puede analizar.
      }
      const file = join(destination, `${String(index + 1).padStart(4, '0')}${pageExtension(entry.entryName)}`)
      await writeFile(file, data)
      pages.push({ file, width, height })
    }

    if (pages.length === 0) throw new Error('El archivo no contiene imágenes compatibles.')
    return pages
  } catch (error) {
    await rm(destination, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function buildPagesFromFiles(files: string[]): Promise<StoredPage[]> {
  return mapLimit(files, 8, async (file) => {
    const dimensions = await readImageMeta(file)
    return { file, ...dimensions }
  })
}

interface BuiltChapter {
  pages: StoredPage[]
  pdfPath?: string
}

async function buildChapterPages(source: ChapterSource, destination: string): Promise<BuiltChapter> {
  if (source.kind === 'images') {
    return { pages: await buildPagesFromFiles(source.images) }
  }
  if (source.kind === 'archive') {
    return { pages: await extractArchive(source.archivePath, destination) }
  }

  const pages = await describePdfPages(source.pdfPath, (index) =>
    join(destination, `${String(index + 1).padStart(4, '0')}.jpg`)
  )
  if (pages.length === 0) throw new Error('El PDF no contiene páginas.')
  return { pages, pdfPath: resolve(source.pdfPath) }
}

// La portada se genera al importar para que la biblioteca muestre algo de inmediato.
// El resto de páginas del PDF se renderizan cuando el lector las solicita.
async function prepareCover(chapters: StoredChapter[]): Promise<void> {
  const chapter = chapters[0]
  const page = chapter?.pages[0]
  if (!chapter?.pdfPath || !page?.pdfPage) return
  try {
    await ensurePdfPage(chapter.pdfPath, page.pdfPage, page.file)
  } catch (error) {
    console.error('No se pudo generar la portada del PDF:', error)
  }
}

async function buildFolderManga(
  directory: string,
  cacheDir: string,
  store: LibraryStore,
  options: BuildOptions = {}
): Promise<StoredManga> {
  const chapterSources = await detectChapters(directory)
  if (chapterSources.length === 0) {
    throw new Error('No se encontraron imágenes (JPG, PNG o WEBP) ni PDF en la carpeta.')
  }

  const mangaId = options.id ?? randomUUID()
  const mangaCache = join(cacheDir, mangaId)
  const createdDirs: string[] = []
  try {
    const chapters: StoredChapter[] = []
    for (const source of chapterSources) {
      const chapterId = randomUUID()
      const chapterCache = join(mangaCache, chapterId)
      createdDirs.push(chapterCache)
      const built = await buildChapterPages(source, chapterCache)
      if (built.pages.length === 0) continue
      chapters.push({
        id: chapterId,
        title: source.title,
        pages: built.pages,
        ...(built.pdfPath ? { pdfPath: built.pdfPath } : {})
      })
    }

    if (chapters.length === 0) throw new Error('No se encontraron páginas legibles.')

    chapters.sort((a, b) => naturalCompare(a.title, b.title))
    await prepareCover(chapters)
    return {
      id: mangaId,
      title: prettyName(basename(directory)) || 'Manga sin título',
      addedAt: options.addedAt ?? Date.now(),
      favorite: false,
      coverPage: chapters[0].pages[0]?.file ?? null,
      chapters,
      lastRead: null,
      status: 'new',
      sourceType: 'folder',
      sourcePath: resolve(directory),
      sourceMtime: options.sourceMtime ?? (await stat(directory)).mtimeMs
    }
  } catch (error) {
    if (options.id) {
      await Promise.all(
        createdDirs.map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined))
      )
    } else {
      await rm(mangaCache, { recursive: true, force: true }).catch(() => undefined)
    }
    throw error
  }
}

async function buildArchiveManga(
  archivePath: string,
  cacheDir: string,
  options: BuildOptions = {}
): Promise<StoredManga> {
  const mangaId = options.id ?? randomUUID()
  const chapterId = randomUUID()
  const mangaCache = join(cacheDir, mangaId)
  const chapterCache = join(mangaCache, chapterId)
  try {
    const pages = await extractArchive(archivePath, chapterCache)
    if (pages.length === 0) throw new Error('El archivo no contiene imágenes compatibles.')
    return {
      id: mangaId,
      title: prettyName(basename(archivePath, extname(archivePath))) || 'Manga sin título',
      addedAt: options.addedAt ?? Date.now(),
      favorite: false,
      coverPage: pages[0].file,
      chapters: [{ id: chapterId, title: 'Capítulo 1', pages }],
      lastRead: null,
      status: 'new',
      sourceType: 'archive',
      sourcePath: resolve(archivePath),
      sourceMtime: options.sourceMtime ?? (await stat(archivePath)).mtimeMs
    }
  } catch (error) {
    await rm(options.id ? chapterCache : mangaCache, { recursive: true, force: true }).catch(
      () => undefined
    )
    throw error
  }
}

async function buildPdfManga(
  pdfPath: string,
  cacheDir: string,
  options: BuildOptions = {}
): Promise<StoredManga> {
  const mangaId = options.id ?? randomUUID()
  const chapterId = randomUUID()
  const mangaCache = join(cacheDir, mangaId)
  const chapterDir = join(mangaCache, chapterId)
  try {
    const pages = await describePdfPages(pdfPath, (index) =>
      join(chapterDir, `${String(index + 1).padStart(4, '0')}.jpg`)
    )
    if (pages.length === 0) throw new Error('El PDF no contiene páginas.')
    const chapters: StoredChapter[] = [
      { id: chapterId, title: 'Capítulo 1', pages, pdfPath: resolve(pdfPath) }
    ]
    await prepareCover(chapters)
    return {
      id: mangaId,
      title: prettyName(basename(pdfPath, extname(pdfPath))) || 'Manga sin título',
      addedAt: options.addedAt ?? Date.now(),
      favorite: false,
      coverPage: pages[0].file,
      chapters,
      lastRead: null,
      status: 'new',
      sourceType: 'pdf',
      sourcePath: resolve(pdfPath),
      sourceMtime: options.sourceMtime ?? (await stat(pdfPath)).mtimeMs
    }
  } catch (error) {
    await rm(options.id ? chapterDir : mangaCache, { recursive: true, force: true }).catch(
      () => undefined
    )
    throw error
  }
}

function isHiddenName(name: string): boolean {
  return name.startsWith('.') || name === '__MACOSX'
}

function isChapterName(name: string): boolean {
  return (
    /^(?:cap(?:[ií]tulo|itulo)?|chapter|ch|tomo|tom|vol(?:ume)?|ep(?:isodio|isode)?)[\s._-]*\d+/i.test(
      name
    ) || /^\d{1,4}(?:[\s._-]|$)/.test(name)
  )
}

async function looksLikeManga(directory: string): Promise<boolean> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return false
  }

  if (
    entries.some(
      (entry) =>
        entry.isFile() &&
        (isImageFile(entry.name) || isArchiveFile(entry.name) || isPdfFile(entry.name))
    )
  ) {
    return true
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || isHiddenName(entry.name)) continue
    const child = join(directory, entry.name)
    const childEntries = await readdir(child, { withFileTypes: true }).catch(() => [])
    if (
      childEntries.some(
        (item) =>
          item.isFile() &&
          (isImageFile(item.name) || isArchiveFile(item.name) || isPdfFile(item.name))
      )
    ) {
      return true
    }
  }

  return false
}

async function discoverAt(directory: string, depth: number, depthLimit: number): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }

  const dirs = entries
    .filter((entry) => entry.isDirectory() && !isHiddenName(entry.name))
    .map((entry) => join(directory, entry.name))
    .sort((a, b) => naturalCompare(a, b))

  const images = entries.filter((entry) => entry.isFile() && isImageFile(entry.name))
  const loose = entries
    .filter(
      (entry) =>
        entry.isFile() && (isArchiveFile(entry.name) || isPdfFile(entry.name))
    )
    .map((entry) => join(directory, entry.name))
    .sort((a, b) => naturalCompare(a, b))

  if (images.length > 0) return [directory]
  if (dirs.length === 0) return loose.length > 0 ? [directory] : []

  // Una carpeta cuyos hijos son capítulos es un manga, no una biblioteca.
  if (dirs.every((dir) => isChapterName(basename(dir)))) return [directory]

  if (depth >= depthLimit) {
    return (await looksLikeManga(directory)) ? [directory] : []
  }

  const found: string[] = [...loose]
  for (const dir of dirs) {
    found.push(...(await discoverAt(dir, depth + 1, depthLimit)))
  }
  return found
}

/**
 * Descubre los mangas de una carpeta raíz. Entiende tanto una biblioteca con
 * una carpeta por manga como una carpeta de manga con capítulos dentro.
 */
export async function discoverMangaPaths(root: string): Promise<string[]> {
  const target = resolve(root)
  const info = await stat(target).catch(() => null)
  if (!info) throw new Error('La carpeta no existe.')
  if (info.isFile()) {
    if (isArchiveFile(target) || isPdfFile(target)) return [target]
    throw new Error('Formato no compatible. Usa CBZ, ZIP, PDF o una carpeta con imágenes.')
  }
  if (!info.isDirectory()) throw new Error('La ruta no es una carpeta.')

  const found = await discoverAt(target, 0, 3)
  return Array.from(new Set(found)).sort((a, b) => naturalCompare(a, b))
}

/** Escanea una carpeta raíz completa e importa o actualiza cada manga. */
export async function scanLibraryRoot(deps: ImportDeps, root: string): Promise<PreparedImport> {
  let paths: string[]
  try {
    paths = await discoverMangaPaths(root)
  } catch (error) {
    return { mangas: [], updated: 0, skipped: 0, errors: [friendlyError(error)] }
  }
  if (paths.length === 0) {
    return {
      mangas: [],
      updated: 0,
      skipped: 0,
      errors: ['No se encontraron mangas en la carpeta seleccionada.']
    }
  }
  return importPaths(deps, paths, { refreshExisting: true })
}

async function buildManga(
  path: string,
  deps: ImportDeps,
  options: BuildOptions = {}
): Promise<StoredManga> {
  const info = await stat(path).catch(() => null)
  if (!info) throw new Error('La ruta no existe.')
  const buildOptions = { ...options, sourceMtime: options.sourceMtime ?? info.mtimeMs }
  if (info.isDirectory()) return buildFolderManga(path, deps.cacheDir, deps.store, buildOptions)
  if (info.isFile() && isArchiveFile(path)) {
    return buildArchiveManga(path, deps.cacheDir, buildOptions)
  }
  if (info.isFile() && isPdfFile(path)) return buildPdfManga(path, deps.cacheDir, buildOptions)
  throw new Error('Formato no compatible. Usa CBZ, ZIP, PDF o una carpeta con imágenes.')
}

export async function importPaths(
  deps: ImportDeps,
  paths: string[],
  options: ImportOptions = {}
): Promise<PreparedImport> {
  const prepared: StoredManga[] = []
  const errors: string[] = []
  let updated = 0
  let skipped = 0
  const seen = new Set<string>()

  for (const rawPath of paths) {
    const path = resolve(rawPath)
    const normalized = normalizeSourcePath(path)
    if (seen.has(normalized)) {
      skipped += 1
      continue
    }
    seen.add(normalized)

    const existing = deps.store.findMangaBySourcePath(path)
    if (existing) {
      if (!options.refreshExisting) {
        skipped += 1
        continue
      }
      try {
        const info = await stat(path)
        if (existing.sourceMtime !== undefined && existing.sourceMtime === info.mtimeMs) {
          skipped += 1
          continue
        }
        const incoming = await buildManga(path, deps, {
          id: existing.id,
          addedAt: existing.addedAt,
          sourceMtime: info.mtimeMs
        })
        const result = await deps.store.refreshManga(existing.id, incoming)
        if (result.changed) updated += 1
        else skipped += 1
      } catch (error) {
        errors.push(`${basename(path)}: ${friendlyError(error)}`)
      }
      continue
    }

    try {
      prepared.push(await buildManga(path, deps))
    } catch (error) {
      errors.push(`${basename(path)}: ${friendlyError(error)}`)
    }
  }

  if (prepared.length > 0) {
    try {
      await deps.store.addMangas(prepared)
    } catch (error) {
      for (const manga of prepared) {
        await rm(join(deps.cacheDir, manga.id), { recursive: true, force: true }).catch(() => undefined)
      }
      errors.push(`No se pudo guardar la biblioteca: ${friendlyError(error)}`)
      return { mangas: [], updated, skipped, errors }
    }
  }

  return { mangas: prepared, updated, skipped, errors }
}
