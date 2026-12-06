import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearUpdaterCache, getUpdaterCacheDir } from '../../src/main/updater-cache'

const temporaryDirectories: string[] = []

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'manga-reader-updater-cache-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('getUpdaterCacheDir', () => {
  it('uses the Windows local app data directory', () => {
    const localAppData = String.raw`C:\Users\lector\AppData\Local`
    expect(getUpdaterCacheDir('win32', { LOCALAPPDATA: localAppData }, String.raw`C:\Users\lector`)).toBe(
      join(localAppData, 'manga-reader-updater')
    )
  })

  it('uses the platform cache root when no override is set', () => {
    expect(getUpdaterCacheDir('darwin', {}, '/Users/lector')).toBe(
      join('/Users/lector', 'Library', 'Caches', 'manga-reader-updater')
    )
    expect(getUpdaterCacheDir('linux', { XDG_CACHE_HOME: '/var/cache' }, '/home/lector')).toBe(
      join('/var/cache', 'manga-reader-updater')
    )
  })
})

describe('clearUpdaterCache', () => {
  it('removes the updater cache without touching sibling app data', async () => {
    const root = await createTemporaryDirectory()
    const cacheDirectory = join(root, 'manga-reader-updater')
    const unrelatedDirectory = join(root, 'other-app')
    await mkdir(cacheDirectory)
    await mkdir(unrelatedDirectory)
    await writeFile(join(cacheDirectory, 'old-installer.exe'), 'old update')
    await writeFile(join(unrelatedDirectory, 'keep.txt'), 'keep')

    await clearUpdaterCache(cacheDirectory, 'idle')

    await expect(stat(cacheDirectory)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(join(unrelatedDirectory, 'keep.txt'), 'utf8')).resolves.toBe('keep')
  })

  it.each(['downloading', 'downloaded'] as const)(
    'preserves the cache while an update is %s',
    async (status) => {
      const root = await createTemporaryDirectory()
      const cacheDirectory = join(root, 'manga-reader-updater')
      await mkdir(cacheDirectory)
      await writeFile(join(cacheDirectory, 'update.exe'), 'keep update')

      await expect(clearUpdaterCache(cacheDirectory, status)).rejects.toThrow()
      await expect(readFile(join(cacheDirectory, 'update.exe'), 'utf8')).resolves.toBe('keep update')
    }
  )
})
