import { app, BrowserWindow, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateState } from '../shared/types'
import { clearUpdaterCache as removeUpdaterCache, getUpdaterCacheDir } from './updater-cache'

const RELEASES_URL = 'https://github.com/DevAldx/lector-de-mangas-local/releases'
const AUTO_CHECK_DELAY_MS = 5000

let state: UpdateState = {
  status: 'idle',
  currentVersion: app.getVersion(),
  availableVersion: null,
  progress: 0,
  message: null,
  portable: false,
  releasesUrl: RELEASES_URL
}

let started = false
let autoCheckTimer: NodeJS.Timeout | null = null

function isPortable(): boolean {
  return Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR)
}

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('updater:state', state)
  }
}

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  broadcast()
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/net::|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|internet/i.test(message)) {
    return 'No se pudo conectar con GitHub. Comprueba tu conexión a internet.'
  }
  if (/404|latest\.ya?ml|app-update|no published versions/i.test(message)) {
    return 'Todavía no hay una versión publicada en GitHub para actualizar.'
  }
  return 'No se pudo comprobar la actualización. Inténtalo más tarde.'
}

export function getUpdateState(): UpdateState {
  return state
}

export async function clearUpdateCache(): Promise<void> {
  if (!app.isPackaged || isPortable()) {
    throw new Error('La limpieza de actualizaciones solo está disponible en la versión instalada.')
  }
  await removeUpdaterCache(getUpdaterCacheDir(), state.status)
}

export function initializeUpdater(): void {
  if (started) return
  started = true

  const portable = isPortable()
  state = {
    ...state,
    currentVersion: app.getVersion(),
    portable,
    status: !app.isPackaged || portable ? 'disabled' : 'idle',
    message: !app.isPackaged
      ? 'Las actualizaciones solo están disponibles en la versión instalada.'
      : portable
        ? 'La versión portable no se actualiza sola. Descarga la nueva versión desde GitHub.'
        : null
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking', message: null, progress: 0 })
  })

  autoUpdater.on('update-available', (info) => {
    setState({
      status: 'available',
      availableVersion: info.version,
      message: null,
      progress: 0
    })
  })

  autoUpdater.on('update-not-available', () => {
    setState({ status: 'not-available', availableVersion: null, message: null, progress: 0 })
  })

  autoUpdater.on('download-progress', (progress) => {
    setState({
      status: 'downloading',
      progress: Math.min(100, Math.max(0, Math.round(progress.percent)))
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    setState({
      status: 'downloaded',
      availableVersion: info.version,
      progress: 100,
      message: null
    })
  })

  autoUpdater.on('error', (error) => {
    console.error('Error en el actualizador:', error)
    setState({ status: 'error', message: friendlyError(error) })
  })

  if (app.isPackaged && !portable) {
    autoCheckTimer = setTimeout(() => {
      void checkForUpdates()
    }, AUTO_CHECK_DELAY_MS)
    autoCheckTimer.unref?.()
  }
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged || isPortable()) return getUpdateState()
  if (state.status === 'checking' || state.status === 'downloading') return getUpdateState()

  setState({ status: 'checking', message: null, progress: 0 })
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    setState({ status: 'error', message: friendlyError(error) })
  }
  return getUpdateState()
}

export async function downloadUpdate(): Promise<UpdateState> {
  if (!app.isPackaged || isPortable() || state.status !== 'available') return getUpdateState()

  setState({ status: 'downloading', progress: 0, message: null })
  try {
    await autoUpdater.downloadUpdate()
  } catch (error) {
    setState({ status: 'error', message: friendlyError(error) })
  }
  return getUpdateState()
}

export function installUpdate(): void {
  if (state.status !== 'downloaded') return
  setImmediate(() => autoUpdater.quitAndInstall(false, true))
}

export function clearAutoCheckTimer(): void {
  if (autoCheckTimer) {
    clearTimeout(autoCheckTimer)
    autoCheckTimer = null
  }
}

export async function openReleasesPage(): Promise<void> {
  await shell.openExternal(RELEASES_URL)
}
