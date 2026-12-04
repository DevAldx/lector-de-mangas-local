import { net, protocol } from 'electron'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ensurePdfPage } from './library/pdf'
import type { LibraryStore, PageSource } from './library/store'

const MIME_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
}

function notFound(): Response {
  return new Response('No encontrado', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' }
  })
}

export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'mreader',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true
      }
    }
  ])
}

async function ensurePageReady(source: PageSource): Promise<void> {
  if (!source.pdfPath || !source.pdfPage) return
  const info = await stat(source.file).catch(() => null)
  if (info && info.isFile() && info.size > 0) return
  await ensurePdfPage(source.pdfPath, source.pdfPage, source.file)
}

export function handleMediaProtocol(store: LibraryStore): void {
  protocol.handle('mreader', async (request) => {
    try {
      const url = new URL(request.url)
      let source: PageSource | null = null

      if (url.hostname === 'cover') {
        const mangaId = url.pathname.split('/').filter(Boolean)[0]
        if (mangaId) source = store.getCoverSource(decodeURIComponent(mangaId))
      } else if (url.hostname === 'page') {
        const [mangaId, chapterId, rawIndex] = url.pathname.split('/').filter(Boolean)
        const index = Number(rawIndex)
        if (mangaId && chapterId && Number.isInteger(index)) {
          source = store.getPageSource(
            decodeURIComponent(mangaId),
            decodeURIComponent(chapterId),
            index
          )
        }
      }

      if (!source) return notFound()

      try {
        await ensurePageReady(source)
      } catch (error) {
        console.error('No se pudo generar la página del PDF:', error)
        return notFound()
      }

      const response = await net.fetch(pathToFileURL(source.file).toString())
      if (!response.ok) return notFound()

      const headers = new Headers(response.headers)
      headers.set(
        'content-type',
        MIME_TYPES[extname(source.file).toLowerCase()] ?? 'application/octet-stream'
      )
      headers.set('cache-control', 'public, max-age=31536000, immutable')
      return new Response(response.body, { status: 200, headers })
    } catch (error) {
      console.error('Error sirviendo una imagen:', error)
      return notFound()
    }
  })
}
