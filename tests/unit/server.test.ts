import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { ServerEvent } from '../../src/shared/types'
import { LibraryServer } from '../../src/main/server'
import { LibraryStore } from '../../src/main/library/store'
import type { StoredManga } from '../../src/main/library/types'

const tempDirs: string[] = []

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => (port ? resolve(port) : reject(new Error('Sin puerto libre.'))))
    })
  })
}

async function createServerFixture(): Promise<{
  store: LibraryStore
  server: LibraryServer
  dataDir: string
  port: number
  token: string
}> {
  const dataDir = await mkdtemp(join(tmpdir(), 'mreader-server-'))
  tempDirs.push(dataDir)

  const store = new LibraryStore(dataDir)
  await store.load()

  const pageFile = join(dataDir, 'cache', 'manga-1', 'chapter-1', '001.png')
  await mkdir(dirname(pageFile), { recursive: true })
  await writeFile(pageFile, PNG_1X1)

  const manga: StoredManga = {
    id: 'manga-1',
    title: 'Manga de prueba',
    addedAt: 1000,
    favorite: false,
    coverPage: pageFile,
    chapters: [
      {
        id: 'chapter-1',
        title: 'Capítulo 1',
        pages: [
          { file: pageFile, width: 1, height: 1 },
          { file: pageFile, width: 1, height: 1 }
        ]
      }
    ],
    lastRead: null,
    status: 'new',
    sourceType: 'folder',
    sourcePath: join(dataDir, 'origen', 'Manga de prueba')
  }
  await store.addMangas([manga])

  const server = new LibraryServer(store, join(dataDir, 'server.json'), {
    name: 'Manga Reader Test',
    version: '0.0.0'
  })
  await server.load()

  const port = await freePort()
  const token = server.getConfig().token
  const state = await server.updateConfig({ enabled: true, port })
  expect(state.status).toBe('running')

  return { store, server, dataDir, port, token }
}

function waitForMessage(socket: WebSocket, type: ServerEvent['type']): Promise<ServerEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', onMessage)
      reject(new Error(`No llegó el evento ${type}.`))
    }, 4000)
    const onMessage = (data: unknown): void => {
      try {
        const message = JSON.parse(String(data)) as ServerEvent
        if (message.type !== type) return
        clearTimeout(timer)
        socket.off('message', onMessage)
        resolve(message)
      } catch {
        // Ignorar mensajes que no son JSON.
      }
    }
    socket.on('message', onMessage)
  })
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('LibraryServer', () => {
  it('protege la API con el token y sirve portadas', async () => {
    const { server, port, token } = await createServerFixture()
    try {
      const health = await fetch(`http://127.0.0.1:${port}/api/health`)
      expect(health.status).toBe(200)

      const denied = await fetch(`http://127.0.0.1:${port}/api/state`)
      expect(denied.status).toBe(401)

      const authorized = await fetch(`http://127.0.0.1:${port}/api/state`, {
        headers: { authorization: `Bearer ${token}` }
      })
      expect(authorized.status).toBe(200)
      const state = (await authorized.json()) as { mangas: Array<{ coverUrl: string | null }> }
      expect(state.mangas[0].coverUrl).toBe('/api/cover/manga-1')

      const cover = await fetch(`http://127.0.0.1:${port}/api/cover/manga-1?token=${token}`)
      expect(cover.status).toBe(200)
      expect(cover.headers.get('content-type')).toBe('image/png')
      expect(Buffer.from(await cover.arrayBuffer())).toEqual(PNG_1X1)
    } finally {
      await server.dispose()
    }
  })

  it('cambia el estado de lectura desde la API', async () => {
    const { server, port, token } = await createServerFixture()
    try {
      const headers = {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      }
      const response = await fetch(`http://127.0.0.1:${port}/api/manga/manga-1/status`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ status: 'completed' })
      })
      expect(response.status).toBe(200)
      const manga = (await response.json()) as { status: string }
      expect(manga.status).toBe('completed')

      const invalid = await fetch(`http://127.0.0.1:${port}/api/manga/manga-1/status`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ status: 'inventado' })
      })
      expect(invalid.status).toBe(400)

      const state = (await (
        await fetch(`http://127.0.0.1:${port}/api/state`, { headers })
      ).json()) as { mangas: Array<{ status: string }> }
      expect(state.mangas[0].status).toBe('completed')
    } finally {
      await server.dispose()
    }
  })

  it('arbitra el progreso por updatedAt y emite eventos por WebSocket', async () => {
    const { server, port, token } = await createServerFixture()
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`)
    socket.on('error', () => undefined)
    try {
      const hello = await waitForMessage(socket, 'hello')
      expect(hello.type).toBe('hello')

      const authorized = {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      }

      const base = Date.now()
      const eventPromise = waitForMessage(socket, 'progress')

      const newer = await fetch(`http://127.0.0.1:${port}/api/progress`, {
        method: 'POST',
        headers: authorized,
        body: JSON.stringify({
          mangaId: 'manga-1',
          chapterId: 'chapter-1',
          page: 1,
          updatedAt: base,
          deviceId: 'iphone'
        })
      })
      const newerBody = (await newer.json()) as {
        applied: boolean
        manga: { lastRead: { page: number; deviceId?: string } | null }
      }
      expect(newerBody.applied).toBe(true)
      expect(newerBody.manga.lastRead).toMatchObject({ page: 1, deviceId: 'iphone' })

      const older = await fetch(`http://127.0.0.1:${port}/api/progress`, {
        method: 'POST',
        headers: authorized,
        body: JSON.stringify({
          mangaId: 'manga-1',
          chapterId: 'chapter-1',
          page: 0,
          updatedAt: base - 5000,
          deviceId: 'ipad'
        })
      })
      const olderBody = (await older.json()) as {
        applied: boolean
        manga: { lastRead: { page: number } | null }
      }
      expect(olderBody.applied).toBe(false)
      expect(olderBody.manga.lastRead?.page).toBe(1)

      const applied = await eventPromise
      expect(applied.type).toBe('progress')
      if (applied.type === 'progress') {
        expect(applied.update.manga.lastRead?.page).toBe(1)
        expect(applied.update.manga.coverUrl).toBe('/api/cover/manga-1')
      }
    } finally {
      socket.close()
      await server.dispose()
    }
  })
})
