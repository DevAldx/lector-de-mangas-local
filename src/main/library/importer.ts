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
  skipped: number
  errors: string[]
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

async function buildFolderManga(directory: string, cacheDir: string, store: LibraryStore): Promise<StoredManga> {
  const chapterSources = await detectChapters(directory)
  if (chapterSources.length === 0) {
    throw new Error('No se encontraron imágenes (JPG, PNG o WEBP) ni PDF en la carpeta.')
  }

  const mangaId = randomUUID()
  const mangaCache = join(cacheDir, mangaId)
  try {
    const chapters: StoredChapter[] = []
    for (const source of chapterSources) {
      const chapterId = randomUUID()
      const built = await buildChapterPages(source, join(mangaCache, chapterId))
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
      addedAt: Date.now(),
      favorite: false,
      coverPage: chapters[0].pages[0]?.file ?? null,
      chapters,
      lastRead: null,
      sourceType: 'folder',
      sourcePath: resolve(directory)
    }
  } catch (error) {
    await rm(mangaCache, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function buildArchiveManga(archivePath: string, cacheDir: string): Promise<StoredManga> {
  const mangaId = randomUUID()
  const chapterId = randomUUID()
  const mangaCache = join(cacheDir, mangaId)
  try {
    const pages = await extractArchive(archivePath, join(mangaCache, chapterId))
    if (pages.length === 0) throw new Error('El archivo no contiene imágenes compatibles.')
    return {
      id: mangaId,
      title: prettyName(basename(archivePath, extname(archivePath))) || 'Manga sin título',
      addedAt: Date.now(),
      favorite: false,
      coverPage: pages[0].file,
      chapters: [{ id: chapterId, title: 'Capítulo 1', pages }],
      lastRead: null,
      sourceType: 'archive',
      sourcePath: resolve(archivePath)
    }
  } catch (error) {
    await rm(mangaCache, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function buildPdfManga(pdfPath: string, cacheDir: string): Promise<StoredManga> {
  const mangaId = randomUUID()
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
      addedAt: Date.now(),
      favorite: false,
      coverPage: pages[0].file,
      chapters,
      lastRead: null,
      sourceType: 'pdf',
      sourcePath: resolve(pdfPath)
    }
  } catch (error) {
    await rm(mangaCache, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function buildManga(path: string, deps: ImportDeps): Promise<StoredManga> {
  const info = await stat(path).catch(() => null)
  if (!info) throw new Error('La ruta no existe.')
  if (info.isDirectory()) return buildFolderManga(path, deps.cacheDir, deps.store)
  if (info.isFile() && isArchiveFile(path)) return buildArchiveManga(path, deps.cacheDir)
  if (info.isFile() && isPdfFile(path)) return buildPdfManga(path, deps.cacheDir)
  throw new Error('Formato no compatible. Usa CBZ, ZIP, PDF o una carpeta con imágenes.')
}

export async function importPaths(deps: ImportDeps, paths: string[]): Promise<PreparedImport> {
  const prepared: StoredManga[] = []
  const errors: string[] = []
  let skipped = 0
  const seen = new Set<string>()

  for (const rawPath of paths) {
    const path = resolve(rawPath)
    const normalized = normalizeSourcePath(path)
    if (seen.has(normalized) || deps.store.hasSourcePath(path)) {
      skipped += 1
      continue
    }
    seen.add(normalized)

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
      return { mangas: [], skipped, errors }
    }
  }

  return { mangas: prepared, skipped, errors }
}
