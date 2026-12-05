import { access, copyFile, mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { importPaths, scanLibraryRoot } from '../../src/main/library/importer'
import { closePdfDocuments, ensurePdfPage } from '../../src/main/library/pdf'
import { LibraryStore } from '../../src/main/library/store'
import { createFixtures, type Fixtures } from '../helpers/fixtures'
import { pagePng } from '../helpers/png'

const tempDirs: string[] = []

interface Workspace {
  store: LibraryStore
  fixtures: Fixtures
}

async function createWorkspace(): Promise<Workspace> {
  const root = await mkdtemp(join(tmpdir(), 'mreader-import-'))
  tempDirs.push(root)
  const store = new LibraryStore(join(root, 'data'))
  await store.load()
  const fixtures = await createFixtures(join(root, 'fixtures'))
  return { store, fixtures }
}

afterEach(async () => {
  await closePdfDocuments()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('importPaths', () => {
  it('importa una carpeta con capítulos en subcarpetas', async () => {
    const { store, fixtures } = await createWorkspace()
    const result = await importPaths({ store, cacheDir: store.cacheDir }, [fixtures.folderPath])

    expect(result.errors).toEqual([])
    expect(result.skipped).toBe(0)
    expect(result.mangas).toHaveLength(1)

    const state = store.getPublicState()
    expect(state.mangas).toHaveLength(1)
    const imported = state.mangas[0]
    expect(imported.title).toBe('Manga de prueba')
    expect(imported.chapters.map((chapter) => chapter.title)).toEqual([
      'Capítulo 01',
      'Capítulo 02'
    ])
    expect(imported.chapters.map((chapter) => chapter.pageCount)).toEqual([2, 3])
    expect(imported.coverUrl).not.toBeNull()
    expect(imported.sourceType).toBe('folder')
  })

  it('importa un archivo CBZ y extrae sus páginas', async () => {
    const { store, fixtures } = await createWorkspace()
    const result = await importPaths({ store, cacheDir: store.cacheDir }, [fixtures.archivePath])

    expect(result.errors).toEqual([])
    expect(result.mangas).toHaveLength(1)

    const imported = store.getPublicState().mangas[0]
    expect(imported.title).toBe('Tomo único')
    expect(imported.chapters).toHaveLength(1)
    expect(imported.chapters[0].title).toBe('Capítulo 1')
    expect(imported.chapters[0].pageCount).toBe(3)

    const extracted = await readdir(join(store.cacheDir, imported.id, imported.chapters[0].id))
    expect(extracted).toEqual(['0001.png', '0002.png', '0003.png'])
    await expect(access(join(store.cacheDir, imported.id, imported.chapters[0].id, '0001.png'))).resolves.toBeUndefined()
  })

  it('importa un PDF sin renderizar todas sus páginas y las genera al pedirlas', async () => {
    const { store, fixtures } = await createWorkspace()
    const result = await importPaths({ store, cacheDir: store.cacheDir }, [fixtures.pdfPath])

    expect(result.errors).toEqual([])
    expect(result.mangas).toHaveLength(1)

    const imported = store.getPublicState().mangas[0]
    expect(imported.title).toBe('PDF de prueba')
    expect(imported.sourceType).toBe('pdf')
    expect(imported.chapters).toHaveLength(1)
    expect(imported.chapters[0].title).toBe('Capítulo 1')
    expect(imported.chapters[0].pageCount).toBe(2)
    expect(imported.coverUrl).not.toBeNull()

    const chapterDir = join(store.cacheDir, imported.id, imported.chapters[0].id)
    const cachedAfterImport = await readdir(chapterDir)
    expect(cachedAfterImport).toEqual(['0001.jpg'])

    const secondPage = join(chapterDir, '0002.jpg')
    await expect(access(secondPage)).rejects.toThrow()
    await ensurePdfPage(fixtures.pdfPath, 2, secondPage)
    await expect(access(secondPage)).resolves.toBeUndefined()
    expect((await readdir(chapterDir)).sort()).toEqual(['0001.jpg', '0002.jpg'])

    const stored = store.getState().mangas[0]
    expect(stored.chapters[0].pdfPath).toBe(fixtures.pdfPath)
    expect(stored.chapters[0].pages[1].pdfPage).toBe(2)
  })

  it('importa varios PDF de una carpeta como capítulos', async () => {
    const { store, fixtures } = await createWorkspace()
    const folderPath = join(fixtures.root, 'Manga en PDF')
    await mkdir(folderPath, { recursive: true })
    await copyFile(fixtures.pdfPath, join(folderPath, 'Tomo 01.pdf'))
    await copyFile(fixtures.pdfPath, join(folderPath, 'Tomo 02.pdf'))

    const result = await importPaths({ store, cacheDir: store.cacheDir }, [folderPath])

    expect(result.errors).toEqual([])
    expect(result.mangas).toHaveLength(1)

    const imported = store.getPublicState().mangas[0]
    expect(imported.title).toBe('Manga en PDF')
    expect(imported.sourceType).toBe('folder')
    expect(imported.chapters.map((chapter) => chapter.title)).toEqual(['Tomo 01', 'Tomo 02'])
    expect(imported.chapters.map((chapter) => chapter.pageCount)).toEqual([2, 2])
  })

  it('omite duplicados en la misma importación y en importaciones posteriores', async () => {
    const { store, fixtures } = await createWorkspace()
    const first = await importPaths({ store, cacheDir: store.cacheDir }, [
      fixtures.folderPath,
      fixtures.folderPath
    ])
    expect(first.mangas).toHaveLength(1)
    expect(first.skipped).toBe(1)

    const second = await importPaths({ store, cacheDir: store.cacheDir }, [fixtures.folderPath])
    expect(second.mangas).toHaveLength(0)
    expect(second.skipped).toBe(1)
    expect(store.getPublicState().mangas).toHaveLength(1)
  })

  it('actualiza un manga existente al escanear capítulos nuevos sin perder el progreso', async () => {
    const { store, fixtures } = await createWorkspace()
    const deps = { store, cacheDir: store.cacheDir }
    await importPaths(deps, [fixtures.folderPath])

    const original = store.getState().mangas[0]
    const originalChapterId = original.chapters[0].id
    store.saveProgress(original.id, originalChapterId, 1, { deviceId: 'test' })

    await mkdir(join(fixtures.folderPath, 'Capítulo 03'), { recursive: true })
    await writeFile(join(fixtures.folderPath, 'Capítulo 03', '001.png'), pagePng(6))
    const future = new Date(Date.now() + 5000)
    await utimes(fixtures.folderPath, future, future)

    const report = await scanLibraryRoot(deps, fixtures.folderPath)

    expect(report.errors).toEqual([])
    expect(report.mangas).toHaveLength(0)
    expect(report.updated).toBe(1)

    const updated = store.getState().mangas[0]
    expect(updated.id).toBe(original.id)
    expect(updated.chapters.map((chapter) => chapter.title)).toEqual([
      'Capítulo 01',
      'Capítulo 02',
      'Capítulo 03'
    ])
    expect(updated.chapters[0].id).toBe(originalChapterId)
    expect(updated.lastRead?.chapterId).toBe(originalChapterId)
    expect(updated.lastRead?.page).toBe(1)
    expect(store.getPublicState().mangas).toHaveLength(1)
  })

  it('informa errores de carpetas vacías y archivos corruptos sin abortar el resto', async () => {
    const { store, fixtures } = await createWorkspace()
    const result = await importPaths({ store, cacheDir: store.cacheDir }, [
      fixtures.emptyFolderPath,
      fixtures.brokenArchivePath,
      fixtures.brokenPdfPath,
      fixtures.archivePath
    ])

    expect(result.errors).toHaveLength(3)
    expect(result.errors[0]).toContain('Sin imágenes')
    expect(result.errors[1]).toContain('Roto')
    expect(result.errors[2]).toContain('PDF roto')
    expect(result.mangas).toHaveLength(1)
    expect(store.getPublicState().mangas).toHaveLength(1)
  })
})
