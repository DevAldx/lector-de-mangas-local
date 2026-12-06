import { app, dialog, ipcMain, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  ImportReport,
  ServerConfigPatch,
  Settings,
  WindowState
} from '../shared/types'
import { importPaths } from './library/importer'
import { LibraryStore } from './library/store'
import type { LibraryServer } from './server'
import {
  checkForUpdates,
  clearUpdateCache,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  openReleasesPage
} from './updater'

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} no válido.`)
  return value
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${label} no válido.`)
  }
  return value as string[]
}

function requireNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} no válido.`)
  return value
}

function emptyReport(store: LibraryStore): ImportReport {
  return { state: store.getPublicState(), imported: 0, skipped: 0, errors: [] }
}

async function runImport(store: LibraryStore, paths: string[]): Promise<ImportReport> {
  const result = await importPaths({ store, cacheDir: store.cacheDir }, paths)
  return {
    state: store.getPublicState(),
    imported: result.mangas.length,
    skipped: result.skipped,
    errors: result.errors
  }
}

export function sendWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const state: WindowState = {
    maximized: win.isMaximized(),
    fullscreen: win.isFullScreen()
  }
  win.webContents.send('window:state', state)
}

export function registerIpc(
  store: LibraryStore,
  getWindow: () => BrowserWindow | null,
  server: LibraryServer
): void {
  const showOpenDialog = async (options: OpenDialogOptions) => {
    const win = getWindow()
    return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)
  }

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform
  }))

  ipcMain.handle('library:get-state', () => store.getPublicState())

  ipcMain.handle('library:import-archives', async () => {
    const result = await showOpenDialog({
      title: 'Importar archivos CBZ o ZIP',
      buttonLabel: 'Importar',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Cómics (CBZ, ZIP)', extensions: ['cbz', 'zip'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return emptyReport(store)
    return runImport(store, result.filePaths)
  })

  ipcMain.handle('library:import-pdfs', async () => {
    const result = await showOpenDialog({
      title: 'Importar archivos PDF',
      buttonLabel: 'Importar',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Documentos PDF', extensions: ['pdf'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return emptyReport(store)
    return runImport(store, result.filePaths)
  })

  ipcMain.handle('library:import-folders', async () => {
    const result = await showOpenDialog({
      title: 'Importar carpeta de manga',
      buttonLabel: 'Importar',
      properties: ['openDirectory', 'multiSelections']
    })
    if (result.canceled || result.filePaths.length === 0) return emptyReport(store)
    return runImport(store, result.filePaths)
  })

  ipcMain.handle('library:import-paths', async (_event, rawPaths: unknown) => {
    const paths = requireStringArray(rawPaths, 'Lista de rutas')
    if (paths.length === 0) return emptyReport(store)
    if (paths.length > 100) throw new Error('Demasiados archivos en una sola importación.')
    return runImport(store, paths)
  })

  ipcMain.handle('library:remove-manga', async (_event, rawId: unknown) => {
    const id = requireString(rawId, 'Manga')
    const removed = await store.removeManga(id)
    if (removed) {
      await rm(join(store.cacheDir, id), { recursive: true, force: true }).catch(() => undefined)
    }
    return store.getPublicState()
  })

  ipcMain.handle('library:toggle-favorite', async (_event, rawId: unknown) => {
    await store.toggleFavorite(requireString(rawId, 'Manga'))
    return store.getPublicState()
  })

  ipcMain.handle('library:set-manga-status', async (_event, rawId: unknown, rawStatus: unknown) => {
    if (
      rawStatus !== 'new' &&
      rawStatus !== 'pending' &&
      rawStatus !== 'reading' &&
      rawStatus !== 'completed' &&
      rawStatus !== 'paused' &&
      rawStatus !== 'dropped'
    ) {
      throw new Error('Estado de lectura no válido.')
    }
    await store.setMangaStatus(requireString(rawId, 'Manga'), rawStatus)
    return store.getPublicState()
  })

  ipcMain.handle('library:create-collection', async (_event, rawName: unknown) => {
    await store.createCollection(requireString(rawName, 'Nombre de colección'))
    return store.getPublicState()
  })

  ipcMain.handle('library:delete-collection', async (_event, rawId: unknown) => {
    await store.deleteCollection(requireString(rawId, 'Colección'))
    return store.getPublicState()
  })

  ipcMain.handle(
    'library:set-manga-collections',
    async (_event, rawMangaId: unknown, rawIds: unknown) => {
      const mangaId = requireString(rawMangaId, 'Manga')
      const collectionIds = requireStringArray(rawIds, 'Colecciones')
      await store.setMangaCollections(mangaId, collectionIds)
      return store.getPublicState()
    }
  )

  ipcMain.handle(
    'library:save-progress',
    (_event, rawMangaId: unknown, rawChapterId: unknown, rawPage: unknown) => {
      const mangaId = requireString(rawMangaId, 'Manga')
      const chapterId = requireString(rawChapterId, 'Capítulo')
      const page = Math.round(requireNumber(rawPage, 'Página'))
      return store.saveProgress(mangaId, chapterId, page, {
        deviceId: server.getConfig().deviceId
      })
    }
  )

  ipcMain.handle('library:get-chapter', (_event, rawMangaId: unknown, rawChapterId: unknown) => {
    return store.getChapterContent(
      requireString(rawMangaId, 'Manga'),
      requireString(rawChapterId, 'Capítulo')
    )
  })

  ipcMain.handle('library:update-settings', async (_event, rawPatch: unknown) => {
    if (typeof rawPatch !== 'object' || rawPatch === null || Array.isArray(rawPatch)) {
      throw new Error('Ajustes no válidos.')
    }
    return store.updateSettings(rawPatch as Partial<Settings>)
  })

  ipcMain.handle('server:get-state', () => server.getState())

  ipcMain.handle('server:start', () => server.start())

  ipcMain.handle('server:stop', () => server.stop())

  ipcMain.handle('server:update-config', async (_event, rawPatch: unknown) => {
    if (typeof rawPatch !== 'object' || rawPatch === null || Array.isArray(rawPatch)) {
      throw new Error('Configuración del servidor no válida.')
    }
    return server.updateConfig(rawPatch as ServerConfigPatch)
  })

  ipcMain.handle('server:rotate-token', () => server.rotateToken())

  ipcMain.handle('server:choose-library-root', async () => {
    const result = await showOpenDialog({
      title: 'Elegir carpeta de mangas',
      buttonLabel: 'Usar esta carpeta',
      properties: ['openDirectory']
    })
    const root = result.filePaths[0]
    if (result.canceled || !root) return null
    const state = await server.setLibraryRoot(root)
    const report = await server.rescan()
    if (report.errors.length > 0) {
      console.error('Errores al escanear la biblioteca:', report.errors)
    }
    return state
  })

  ipcMain.handle('server:clear-library-root', () => server.setLibraryRoot(null))

  ipcMain.handle('server:rescan', () => server.rescan())

  ipcMain.handle('updater:get-state', () => getUpdateState())

  ipcMain.handle('updater:check', () => checkForUpdates())

  ipcMain.handle('updater:download', () => downloadUpdate())

  ipcMain.handle('updater:clear-cache', () => clearUpdateCache())

  ipcMain.on('updater:install', () => installUpdate())

  ipcMain.handle('updater:open-releases', () => openReleasesPage())

  ipcMain.handle('window:get-state', () => {
    const win = getWindow()
    return {
      maximized: win?.isMaximized() ?? false,
      fullscreen: win?.isFullScreen() ?? false
    } satisfies WindowState
  })

  ipcMain.handle('window:set-fullscreen', (_event, rawValue: unknown) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.setFullScreen(Boolean(rawValue))
  })

  ipcMain.on('window:minimize', () => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.minimize()
  })

  ipcMain.on('window:toggle-maximize', () => {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })

  ipcMain.on('window:close', () => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.close()
  })
}
