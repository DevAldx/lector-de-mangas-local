import { app, BrowserWindow, Menu, nativeImage, session, Tray } from 'electron'
import { join, resolve } from 'node:path'
import { LibraryStore } from './library/store'
import { setPdfjsDirectory } from './library/pdf'
import { registerIpc, sendWindowState } from './ipc'
import { handleMediaProtocol, registerMediaScheme } from './protocol'
import { LibraryServer } from './server'
import { clearAutoCheckTimer, initializeUpdater } from './updater'

app.setName('Manga Reader')
app.setAppUserModelId('com.local.mangareader')

const dataDirOverride = process.env.MANGA_READER_DATA_DIR
if (dataDirOverride) app.setPath('userData', resolve(dataDirOverride))

const store = new LibraryStore(join(app.getPath('userData'), 'library'))
let mainWindow: BrowserWindow | null = null
let server: LibraryServer | null = null
let tray: Tray | null = null
let isQuitting = false
let showedBackgroundHint = false

registerMediaScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    if (!mainWindow.isVisible()) mainWindow.show()
    mainWindow.focus()
  })

  app.whenReady().then(start).catch((error) => {
    console.error('No se pudo iniciar la aplicación:', error)
    app.quit()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  app.on('before-quit', () => {
    isQuitting = true
    clearAutoCheckTimer()
    if (server) void server.dispose()
    store.flushSync()
  })
}

async function start(): Promise<void> {
  Menu.setApplicationMenu(null)
  setPdfjsDirectory(
    app.isPackaged
      ? join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'pdfjs-dist')
      : join(app.getAppPath(), 'node_modules', 'pdfjs-dist')
  )
  await store.load()
  handleMediaProtocol(store)

  server = new LibraryServer(store, join(store.dataDir, 'server.json'), {
    name: 'Manga Reader',
    version: app.getVersion()
  })
  await server.load()

  registerIpc(store, () => mainWindow, server)
  wireLibraryServer(server)
  initializeUpdater()

  if (server.getConfig().enabled) void server.start()

  if (app.isPackaged) {
    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: mreader:",
      "font-src 'self'",
      "connect-src 'self'",
      "media-src 'self' mreader:",
      "object-src 'none'",
      "base-uri 'none'"
    ].join('; ')

    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp]
        }
      })
    })
  }

  createWindow()
  createTray()
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send(channel, payload)
}

function wireLibraryServer(libraryServer: LibraryServer): void {
  store.onChange((event) => {
    if (event.type === 'progress') {
      sendToRenderer('library:progress', event.update)
    } else {
      sendToRenderer('library:changed', event.state)
    }
  })

  libraryServer.onState((state) => {
    sendToRenderer('server:state', state)
    rebuildTrayMenu()
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    show: false,
    frame: false,
    backgroundColor: '#0a0a0c',
    title: 'Manga Reader',
    icon: join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow = win

  win.once('ready-to-show', () => {
    win.show()
  })

  const pushWindowState = () => sendWindowState(win)
  win.on('maximize', pushWindowState)
  win.on('unmaximize', pushWindowState)
  win.on('enter-full-screen', pushWindowState)
  win.on('leave-full-screen', pushWindowState)
  win.webContents.on('did-finish-load', pushWindowState)
  // Cerrar la ventana deja la app en segundo plano para no cortar la
  // conexión con el iPhone; salir de verdad solo desde la bandeja.
  win.on('close', (event) => {
    store.flushSync()
    if (!isQuitting) {
      event.preventDefault()
      win.hide()
      notifyBackgroundOnce()
    }
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  const devTools = process.env.MANGA_READER_DEVTOOLS === '1'
  if (devTools) win.webContents.openDevTools({ mode: 'detach' })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function createTray(): void {
  if (tray) return
  const icon = nativeImage
    .createFromPath(join(__dirname, '../../build/icon.png'))
    .resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  rebuildTrayMenu()
}

function rebuildTrayMenu(): void {
  if (!tray || !server) return
  const running = server.getState().status === 'running'
  const port = server.getConfig().port

  tray.setToolTip(
    running ? `Manga Reader · servidor activo (puerto ${port})` : 'Manga Reader · servidor apagado'
  )
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Mostrar Manga Reader', click: () => showMainWindow() },
      { type: 'separator' },
      {
        label: running ? `Detener servidor (puerto ${port})` : 'Iniciar servidor',
        click: () => {
          if (!server) return
          void (running ? server.stop() : server.start())
        }
      },
      { type: 'separator' },
      { label: 'Salir', click: () => app.quit() }
    ])
  )
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function notifyBackgroundOnce(): void {
  if (showedBackgroundHint || process.platform !== 'win32') return
  showedBackgroundHint = true
  tray?.displayBalloon({
    icon: nativeImage.createFromPath(join(__dirname, '../../build/icon.png')),
    title: 'Manga Reader sigue activo',
    content:
      'La conexión con tu iPhone continúa en segundo plano. Usa el icono de la bandeja para volver a abrir la app o cerrarla del todo.'
  })
}
