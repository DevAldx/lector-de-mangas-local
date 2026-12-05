import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { StoredManga } from '../../src/main/library/types'
import { LibraryStore } from '../../src/main/library/store'

const tempDirs: string[] = []

async function createStore(): Promise<{ store: LibraryStore; dataDir: string }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'mreader-store-'))
  tempDirs.push(dataDir)
  const store = new LibraryStore(dataDir)
  await store.load()
  return { store, dataDir }
}

function manga(id = 'manga-1'): StoredManga {
  return {
    id,
    title: 'Manga de prueba',
    addedAt: 1000,
    favorite: false,
    coverPage: join('cache', id, 'chapter-1', '001.jpg'),
    chapters: [
      {
        id: 'chapter-1',
        title: 'Capítulo 1',
        pages: [
          { file: join('cache', id, 'chapter-1', '001.jpg'), width: 600, height: 900 },
          { file: join('cache', id, 'chapter-1', '002.jpg'), width: 600, height: 900 }
        ]
      },
      {
        id: 'chapter-2',
        title: 'Capítulo 2',
        pages: [{ file: join('cache', id, 'chapter-2', '001.jpg'), width: 800, height: 1200 }]
      }
    ],
    lastRead: null,
    status: 'new',
    sourceType: 'folder',
    sourcePath: join('origen', 'Manga de prueba')
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('LibraryStore', () => {
  it('arranca vacío con los ajustes predeterminados', async () => {
    const { store } = await createStore()
    const state = store.getPublicState()
    expect(state.mangas).toEqual([])
    expect(state.collections).toEqual([])
    expect(state.history).toEqual([])
    expect(state.settings).toEqual({ accent: '#8b7cf6', readingMode: 'vertical', sortBy: 'recent' })
  })

  it('guarda mangas y los recupera tras recargar', async () => {
    const { store, dataDir } = await createStore()
    await store.addMangas([manga()])
    await store.flush()

    const reloaded = new LibraryStore(dataDir)
    await reloaded.load()
    const state = reloaded.getPublicState()
    expect(state.mangas).toHaveLength(1)
    expect(state.mangas[0]).toMatchObject({
      id: 'manga-1',
      title: 'Manga de prueba',
      favorite: false
    })
    expect(state.mangas[0].chapters.map((chapter) => chapter.title)).toEqual([
      'Capítulo 1',
      'Capítulo 2'
    ])
    expect(state.mangas[0].coverUrl).toContain('mreader://cover/manga-1')
  })

  it('limita el progreso al rango de páginas y actualiza el historial', async () => {
    const { store } = await createStore()
    await store.addMangas([manga()])

    const first = store.saveProgress('manga-1', 'chapter-1', 50)
    expect(first.manga.lastRead).toMatchObject({ chapterId: 'chapter-1', page: 1, pageCount: 2 })
    expect(first.history).toMatchObject({ mangaId: 'manga-1', chapterId: 'chapter-1', page: 1, total: 2 })

    const second = store.saveProgress('manga-1', 'chapter-2', -4)
    expect(second.manga.lastRead).toMatchObject({ chapterId: 'chapter-2', page: 0, pageCount: 1 })

    const history = store.getPublicState().history
    expect(history).toHaveLength(2)
    expect(history[0].chapterId).toBe('chapter-2')

    store.saveProgress('manga-1', 'chapter-2', 0)
    expect(store.getPublicState().history).toHaveLength(2)
  })

  it('inicia los mangas nuevos como «Nuevo» y pasa a «Leyendo» al leer', async () => {
    const { store } = await createStore()
    await store.addMangas([manga()])
    expect(store.getPublicState().mangas[0].status).toBe('new')

    const update = store.saveProgress('manga-1', 'chapter-1', 0)
    expect(update.manga.status).toBe('reading')
    expect(store.getPublicState().mangas[0].status).toBe('reading')
  })

  it('respeta el estado manual frente a las transiciones automáticas', async () => {
    const { store, dataDir } = await createStore()
    await store.addMangas([manga()])

    await store.setMangaStatus('manga-1', 'paused')
    expect(store.getPublicState().mangas[0].status).toBe('paused')

    // Leer no debe reabrir un manga que el usuario puso en pausa.
    store.saveProgress('manga-1', 'chapter-1', 0)
    expect(store.getPublicState().mangas[0].status).toBe('paused')

    await store.setMangaStatus('manga-1', 'completed')
    store.saveProgress('manga-1', 'chapter-1', 1)
    expect(store.getPublicState().mangas[0].status).toBe('completed')

    await expect(store.setMangaStatus('manga-1', 'inventado' as never)).rejects.toThrow(/Estado/)

    await store.flush()
    const reloaded = new LibraryStore(dataDir)
    await reloaded.load()
    expect(reloaded.getPublicState().mangas[0].status).toBe('completed')
  })

  it('migra mangas antiguos sin estado según su progreso', async () => {
    const { dataDir } = await createStore()
    const legacy = manga()
    delete (legacy as { status?: unknown }).status
    await writeFile(
      join(dataDir, 'state.json'),
      JSON.stringify({ version: 1, mangas: [legacy], collections: [], history: [], settings: {} }),
      'utf8'
    )

    const store = new LibraryStore(dataDir)
    await store.load()
    expect(store.getPublicState().mangas[0].status).toBe('new')

    const other = manga('manga-2')
    delete (other as { status?: unknown }).status
    other.lastRead = { chapterId: 'chapter-1', page: 1, updatedAt: 2000 }
    await writeFile(
      join(dataDir, 'state.json'),
      JSON.stringify({ version: 1, mangas: [other], collections: [], history: [], settings: {} }),
      'utf8'
    )
    const second = new LibraryStore(dataDir)
    await second.load()
    expect(second.getPublicState().mangas[0].status).toBe('reading')
  })

  it('conserva el estado al reescanear o actualizar un manga', async () => {
    const { store } = await createStore()
    await store.addMangas([manga()])
    await store.setMangaStatus('manga-1', 'dropped')

    const scanned = manga()
    scanned.status = 'new'
    scanned.chapters[0].pages.push({
      file: join('cache', 'manga-1', 'chapter-1', '003.jpg'),
      width: 600,
      height: 900
    })
    await store.refreshManga('manga-1', scanned)
    expect(store.getPublicState().mangas[0].status).toBe('dropped')
  })

  it('alterna favoritos y gestiona colecciones', async () => {
    const { store } = await createStore()
    await store.addMangas([manga()])

    expect((await store.toggleFavorite('manga-1')).favorite).toBe(true)
    expect(store.getPublicState().mangas[0].favorite).toBe(true)

    const collection = await store.createCollection('Shōnen')
    expect(collection.name).toBe('Shōnen')
    await expect(store.createCollection('shonen')).rejects.toThrow(/Ya existe/)

    await store.setMangaCollections('manga-1', [collection.id])
    const state = store.getPublicState()
    expect(state.collections[0].mangaIds).toEqual(['manga-1'])
    expect(state.mangas[0].collectionIds).toEqual([collection.id])

    await store.setMangaCollections('manga-1', [])
    expect(store.getPublicState().collections[0].mangaIds).toEqual([])

    await store.deleteCollection(collection.id)
    expect(store.getPublicState().collections).toEqual([])
  })

  it('elimina un manga de colecciones e historial', async () => {
    const { store } = await createStore()
    await store.addMangas([manga(), manga('manga-2')])
    const collection = await store.createCollection('Favoritos')
    await store.setMangaCollections('manga-1', [collection.id])
    store.saveProgress('manga-1', 'chapter-1', 0)

    const removed = await store.removeManga('manga-1')
    expect(removed?.id).toBe('manga-1')

    const state = store.getPublicState()
    expect(state.mangas.map((item) => item.id)).toEqual(['manga-2'])
    expect(state.collections[0].mangaIds).toEqual([])
    expect(state.history).toEqual([])
  })

  it('valida y persiste los ajustes', async () => {
    const { store, dataDir } = await createStore()
    const settings = await store.updateSettings({
      accent: '#5B9DFF',
      readingMode: 'horizontal',
      sortBy: 'title'
    })
    expect(settings).toEqual({ accent: '#5b9dff', readingMode: 'horizontal', sortBy: 'title' })

    await expect(store.updateSettings({ accent: 'azul' })).rejects.toThrow(/acento/)
    await expect(store.updateSettings({ readingMode: 'diagonal' as never })).rejects.toThrow(/lectura/)
    await expect(store.updateSettings({ sortBy: 'random' as never })).rejects.toThrow(/Orden/)

    await store.flush()
    const reloaded = new LibraryStore(dataDir)
    await reloaded.load()
    expect(reloaded.getPublicState().settings).toEqual({
      accent: '#5b9dff',
      readingMode: 'horizontal',
      sortBy: 'title'
    })
  })

  it('respalda y recupera un estado corrupto', async () => {
    const { dataDir } = await createStore()
    await writeFile(join(dataDir, 'state.json'), '{ esto no es json', 'utf8')

    const store = new LibraryStore(dataDir)
    await store.load()
    expect(store.getPublicState().mangas).toEqual([])

    const files = await readFile(join(dataDir, 'state.json'), 'utf8').catch(() => '')
    expect(files).toBe('')
  })

  it('expone el contenido del capítulo y las rutas de página', async () => {
    const { store } = await createStore()
    await store.addMangas([manga()])

    const content = store.getChapterContent('manga-1', 'chapter-1')
    expect(content).toMatchObject({
      mangaId: 'manga-1',
      chapterId: 'chapter-1',
      title: 'Capítulo 1',
      chapterIndex: 0,
      chapterCount: 2
    })
    expect(content.pages).toHaveLength(2)
    expect(store.getPageFile('manga-1', 'chapter-1', 0)).toContain('001.jpg')
    expect(store.getPageFile('manga-1', 'chapter-1', 9)).toBeNull()
    expect(store.getCoverFile('manga-1')).toContain('001.jpg')
    expect(() => store.getChapterContent('manga-1', 'missing')).toThrow(/capítulo/)
  })
})
