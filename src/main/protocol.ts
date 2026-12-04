import { net, protocol } from 'electron'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { LibraryStore } from './library/store'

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

export function handleMediaProtocol(store: LibraryStore): void {
  protocol.handle('mreader', async (request) => {
    try {
      const url = new URL(request.url)
      let file: string | null = null

      if (url.hostname === 'cover') {
        const mangaId = url.pathname.split('/').filter(Boolean)[0]
        if (mangaId) file = store.getCoverFile(decodeURIComponent(mangaId))
      } else if (url.hostname === 'page') {
        const [mangaId, chapterId, rawIndex] = url.pathname.split('/').filter(Boolean)
        const index = Number(rawIndex)
        if (mangaId && chapterId && Number.isInteger(index)) {
          file = store.getPageFile(
            decodeURIComponent(mangaId),
            decodeURIComponent(chapterId),
            index
          )
        }
      }

      if (!file) return notFound()

      const response = await net.fetch(pathToFileURL(file).toString())
      if (!response.ok) return notFound()

      const headers = new Headers(response.headers)
      headers.set('content-type', MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream')
      headers.set('cache-control', 'public, max-age=31536000, immutable')
      return new Response(response.body, { status: 200, headers })
    } catch (error) {
      console.error('Error sirviendo una imagen:', error)
      return notFound()
    }
  })
}
