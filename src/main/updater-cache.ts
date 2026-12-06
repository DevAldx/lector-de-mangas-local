import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { UpdateState } from '../shared/types'

export const UPDATER_CACHE_DIR_NAME = 'manga-reader-updater'

export function getUpdaterCacheDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string {
  let cacheRoot: string
  if (platform === 'win32') {
    cacheRoot = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
  } else if (platform === 'darwin') {
    cacheRoot = join(home, 'Library', 'Caches')
  } else {
    cacheRoot = env.XDG_CACHE_HOME || join(home, '.cache')
  }
  return join(cacheRoot, UPDATER_CACHE_DIR_NAME)
}

export async function clearUpdaterCache(
  cacheDirectory: string,
  status: UpdateState['status']
): Promise<void> {
  if (status === 'downloading' || status === 'downloaded') {
    throw new Error('No se puede borrar la caché mientras hay una actualización pendiente.')
  }
  await rm(cacheDirectory, { recursive: true, force: true })
}
