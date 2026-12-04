import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { StoredPage } from './types'

const TARGET_LONG_SIDE = 1800
const MIN_SCALE = 1
const MAX_SCALE = 4
const JPEG_QUALITY = 90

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

let pdfjsDirectory: string | null = null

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

async function loadPdfRuntime(directory: string): Promise<PdfRuntime> {
  const canvas = loadCanvasModule(directory)
  installCanvasGlobals(canvas)
  const modulePath = join(directory, 'legacy', 'build', 'pdf.mjs')
  const pdfjs = (await import(/* @vite-ignore */ pathToFileURL(modulePath).href)) as PdfJsModule
  return { pdfjs, canvas }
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
  if (!Number.isFinite(longSide) || longSide <= 0) return MIN_SCALE
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, TARGET_LONG_SIDE / longSide))
}

export async function renderPdfPages(
  pdfPath: string,
  destination: string,
  firstPageFile: (index: number) => string
): Promise<StoredPage[]> {
  const directory = resolvePdfjsDirectory()
  const runtime = await loadPdfRuntime(directory)
  const { pdfjs } = runtime
  await mkdir(destination, { recursive: true })
  const loadingTask = pdfjs.getDocument({
    ...pdfjsOptions(directory),
    data: new Uint8Array(await readFile(pdfPath))
  })

  try {
    const document = await loadingTask.promise
    if (document.numPages <= 0) throw new Error('El PDF no contiene páginas.')

    const pages: StoredPage[] = []
    for (let index = 1; index <= document.numPages; index += 1) {
      const page = await document.getPage(index)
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
        const file = firstPageFile(index - 1)
        await writeFile(file, canvas.toBuffer('image/jpeg', JPEG_QUALITY))
        pages.push({ file, width, height })
      } finally {
        page.cleanup()
      }
    }

    if (pages.length === 0) throw new Error('El PDF no contiene páginas.')
    return pages
  } catch (error) {
    throw friendlyPdfError(error)
  } finally {
    await loadingTask.destroy().catch(() => undefined)
  }
}
