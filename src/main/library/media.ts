import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { extname } from 'node:path'
import { ensurePdfPage } from './pdf'
import type { PageSource } from './store'

const MIME_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif'
}

export function mimeTypeFor(file: string): string {
  return MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/** Genera la página del PDF si todavía no existe en caché. */
export async function ensurePageReady(source: PageSource): Promise<void> {
  if (!source.pdfPath || !source.pdfPage) return
  const info = await stat(source.file).catch(() => null)
  if (info && info.isFile() && info.size > 0) return
  await ensurePdfPage(source.pdfPath, source.pdfPage, source.file)
}

/** Envía un archivo de imagen con caché inmutable. */
export async function sendFile(
  res: ServerResponse,
  file: string,
  options: { cache?: boolean } = {}
): Promise<void> {
  const info = await stat(file).catch(() => null)
  if (!info || !info.isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('No encontrado')
    return
  }

  res.writeHead(200, {
    'content-type': mimeTypeFor(file),
    'content-length': info.size,
    'cache-control': options.cache === false ? 'no-store' : 'public, max-age=31536000, immutable'
  })

  await new Promise<void>((resolve) => {
    const stream = createReadStream(file)
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      resolve()
    }
    stream.on('error', () => {
      if (!res.writableEnded) res.destroy()
      finish()
    })
    stream.on('close', finish)
    stream.pipe(res)
  })
}
