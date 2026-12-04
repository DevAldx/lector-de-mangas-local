import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { StoredPage } from './types'

const TARGET_LONG_SIDE = 1800
const MIN_SCALE = 0.2
const MAX_SCALE = 4
const JPEG_QUALITY = 90
const MAX_OPEN_DOCUMENTS = 2
const MAX_PARALLEL_RENDERS = 2
const PAGE_INFO_PARALLELISM = 4

interface PdfViewport {
  width: number
  height: number
}

interface PdfPage {
  getViewport(params: { scale: number }): PdfViewport
  render(params: {
    canvasContext: unknown
    viewport: unknown
    canvas: unknown
  }): { promise: Promise<void> }
  cleanup(): void
}

interface PdfDocument {
  numPages: number
  getPage(page: number): Promise<PdfPage>
  destroy(): Promise<void>
}

interface PdfLoadingTask {
  promise: Promise<PdfDocument>
  destroy(): Promise<void>
}

interface PdfJsModule {
  getDocument(options: Record<string, unknown>): PdfLoadingTask
}

type CanvasModule = typeof import('@napi-rs/canvas')

interface PdfRuntime {
  pdfjs: PdfJsModule
  canvas: CanvasModule
}

interface OpenPdf {
  loadingTask: PdfLoadingTask
  document: PdfDocument
  active: number
  lastUsed: number
}

let pdfjsDirectory: string | null = null
let runtimePromise: Promise<PdfRuntime> | null = null
let runtimeDirectory: string | null = null

const openDocuments = new Map<string, OpenPdf>()
const pendingDocuments = new Map<string, Promise<OpenPdf>>()
const pendingPages = new Map<string, Promise<void>>()

let activeRenders = 0
const renderWaiters: Array<() => void> = []

export function setPdfjsDirectory(directory: string): void {
  pdfjsDirectory = directory
}

function resolvePdfjsDirectory(): string {
  return (
    pdfjsDirectory ??
    process.env.MANGA_READER_PDFJS_DIR ??
    join(process.cwd(), 'node_modules', 'pdfjs-dist')
  )
}

function installCanvasGlobals(canvas: CanvasModule): void {
  const globals = globalThis as Record<string, unknown>
  globals.DOMMatrix ??= canvas.DOMMatrix
  globals.ImageData ??= canvas.ImageData
  globals.Path2D ??= canvas.Path2D
}

function loadCanvasModule(directory: string): CanvasModule {
  // Cargamos canvas desde el mismo directorio que pdfjs-dist para que ambos
  // compartan la misma instancia, también dentro de app.asar.unpacked.
  return createRequire(join(directory, 'package.json'))('@napi-rs/canvas') as CanvasModule
}

function factoryUrl(directory: string, ...parts: string[]): string {
  return `${join(directory, ...parts).replace(/\\/g, '/')}/`
}

function pdfjsOptions(directory: string): Record<string, unknown> {
  return {
    disableWorker: true,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
    standardFontDataUrl: factoryUrl(directory, 'standard_fonts'),
    cMapUrl: factoryUrl(directory, 'cmaps'),
    cMapPacked: true,
    wasmUrl: factoryUrl(directory, 'wasm')
  }
}

async function getRuntime(): Promise<PdfRuntime> {
  const directory = resolvePdfjsDirectory()
  if (!runtimePromise || runtimeDirectory !== directory) {
    runtimeDirectory = directory
    runtimePromise = (async () => {
      const canvas = loadCanvasModule(directory)
      installCanvasGlobals(canvas)
      const modulePath = join(directory, 'legacy', 'build', 'pdf.mjs')
      const pdfjs = (await import(/* @vite-ignore */ pathToFileURL(modulePath).href)) as PdfJsModule
      return { pdfjs, canvas }
    })()
  }
  return runtimePromise
}

function friendlyPdfError(error: unknown): Error {
  if (error instanceof Error) {
    const name = error.name
    if (name === 'PasswordException') {
      return new Error('El PDF está protegido con contraseña.')
    }
    if (name === 'InvalidPDFException') {
      return new Error('El archivo no es un PDF válido.')
    }
    if (/password/i.test(error.message)) {
      return new Error('El PDF está protegido con contraseña.')
    }
    return error
  }
  return new Error('No se pudo leer el PDF.')
}

function renderScale(width: number, height: number): number {
  const longSide = Math.max(width, height)
  if (!Number.isFinite(longSide) || longSide <= 0) return 1
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, TARGET_LONG_SIDE / longSide))
}

async function isUsableFile(file: string): Promise<boolean> {
  const info = await stat(file).catch(() => null)
  return Boolean(info && info.isFile() && info.size > 0)
}

function evictDocuments(keepKey: string): void {
  if (openDocuments.size <= MAX_OPEN_DOCUMENTS) return
  const candidates = [...openDocuments.entries()]
    .filter(([key, entry]) => key !== keepKey && entry.active === 0)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed)

  for (const [key, entry] of candidates) {
    if (openDocuments.size <= MAX_OPEN_DOCUMENTS) break
    openDocuments.delete(key)
    void entry.loadingTask.destroy().catch(() => undefined)
  }
}

async function openDocument(pdfPath: string): Promise<OpenPdf> {
  const key = resolve(pdfPath)
  const cached = openDocuments.get(key)
  if (cached) {
    cached.lastUsed = Date.now()
    return cached
  }

  const pending = pendingDocuments.get(key)
  if (pending) return pending

  const task = (async () => {
    const directory = resolvePdfjsDirectory()
    const runtime = await getRuntime()
    const loadingTask = runtime.pdfjs.getDocument({
      ...pdfjsOptions(directory),
      // pdfjs-dist rechaza explícitamente los Buffer de Node.
      data: new Uint8Array(await readFile(key))
    })
    try {
      const document = await loadingTask.promise
      if (document.numPages <= 0) throw new Error('El PDF no contiene páginas.')
      const entry: OpenPdf = { loadingTask, document, active: 0, lastUsed: Date.now() }
      openDocuments.set(key, entry)
      evictDocuments(key)
      return entry
    } catch (error) {
      await loadingTask.destroy().catch(() => undefined)
      throw friendlyPdfError(error)
    }
  })()

  pendingDocuments.set(key, task)
  try {
    return await task
  } finally {
    pendingDocuments.delete(key)
  }
}

async function withRenderSlot<T>(run: () => Promise<T>): Promise<T> {
  if (activeRenders >= MAX_PARALLEL_RENDERS) {
    await new Promise<void>((resolveSlot) => renderWaiters.push(resolveSlot))
  }
  activeRenders += 1
  try {
    return await run()
  } finally {
    activeRenders -= 1
    renderWaiters.shift()?.()
  }
}

async function renderPage(entry: OpenPdf, pageNumber: number, file: string): Promise<void> {
  const runtime = await getRuntime()
  const page = await entry.document.getPage(pageNumber)
  try {
    const baseViewport = page.getViewport({ scale: 1 })
    const scale = renderScale(baseViewport.width, baseViewport.height)
    const viewport = page.getViewport({ scale })
    const width = Math.max(1, Math.ceil(viewport.width))
    const height = Math.max(1, Math.ceil(viewport.height))
    const canvas = runtime.canvas.createCanvas(width, height)
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    await page.render({ canvasContext: context, viewport, canvas }).promise

    await mkdir(dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temporary, canvas.toBuffer('image/jpeg', JPEG_QUALITY))
    try {
      await rename(temporary, file)
    } catch {
      await rm(file, { force: true })
      await rename(temporary, file)
    }
  } finally {
    page.cleanup()
  }
}

/**
 * Lee la estructura del PDF (número de páginas y tamaño) sin renderizarlas.
 * Las páginas se generan después, solo cuando el lector las pide.
 */
export async function describePdfPages(
  pdfPath: string,
  pageFile: (index: number) => string
): Promise<StoredPage[]> {
  const entry = await openDocument(pdfPath)
  entry.active += 1
  entry.lastUsed = Date.now()

  try {
    const total = entry.document.numPages
    if (total <= 0) throw new Error('El PDF no contiene páginas.')
    const pages = new Array<StoredPage>(total)
    let cursor = 1

    const workers = Array.from({ length: Math.min(PAGE_INFO_PARALLELISM, total) }, async () => {
      while (cursor <= total) {
        const index = cursor
        cursor += 1
        const page = await entry.document.getPage(index)
        try {
          const viewport = page.getViewport({ scale: 1 })
          pages[index - 1] = {
            file: pageFile(index - 1),
            width: Math.max(1, Math.ceil(viewport.width)),
            height: Math.max(1, Math.ceil(viewport.height)),
            pdfPage: index
          }
        } finally {
          page.cleanup()
        }
      }
    })

    await Promise.all(workers)
    return pages
  } catch (error) {
    throw friendlyPdfError(error)
  } finally {
    entry.active -= 1
    entry.lastUsed = Date.now()
    evictDocuments(resolve(pdfPath))
  }
}

/**
 * Renderiza una página concreta a JPEG si todavía no existe en la caché.
 * Varias peticiones para el mismo archivo comparten el mismo trabajo.
 */
export async function ensurePdfPage(
  pdfPath: string,
  pageNumber: number,
  file: string
): Promise<void> {
  if (await isUsableFile(file)) return

  const key = resolve(file)
  const existing = pendingPages.get(key)
  if (existing) return existing

  const task = (async () => {
    const entry = await openDocument(pdfPath)
    entry.active += 1
    entry.lastUsed = Date.now()
    try {
      await withRenderSlot(() => renderPage(entry, pageNumber, file))
    } finally {
      entry.active -= 1
      entry.lastUsed = Date.now()
      evictDocuments(resolve(pdfPath))
    }
  })()

  pendingPages.set(key, task)
  try {
    await task
  } finally {
    pendingPages.delete(key)
  }
}

/** Libera los documentos PDF abiertos (usado al cerrar la app y en las pruebas). */
export async function closePdfDocuments(): Promise<void> {
  const entries = [...openDocuments.values()]
  openDocuments.clear()
  await Promise.all(entries.map((entry) => entry.loadingTask.destroy().catch(() => undefined)))
}
