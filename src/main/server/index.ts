import { randomBytes, timingSafeEqual } from 'node:crypto'
import { stat } from 'node:fs/promises'
import {
  createServer,
  type IncomingMessage,
  type ServerResponse
} from 'node:http'
import { networkInterfaces } from 'node:os'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import type { FSWatcher } from 'chokidar'
import { isMangaStatus } from '../../shared/api'
import type {
  LibraryScanReport,
  LibraryState,
  Manga,
  ProgressUpdate,
  ServerConfig,
  ServerConfigPatch,
  ServerEvent,
  ServerState,
  Settings
} from '../../shared/types'
import { scanLibraryRoot } from '../library/importer'
import { ensurePageReady, sendFile } from '../library/media'
import type { LibraryStore } from '../library/store'
import {
  createDefaultServerConfig,
  loadServerConfig,
  MAX_SERVER_PORT,
  MIN_SERVER_PORT,
  saveServerConfig
} from './config'

const MAX_BODY_BYTES = 1024 * 1024
const WATCHDOG_MS = 30_000
const RESCAN_DEBOUNCE_MS = 1500

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function decodePart(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    return decodeURIComponent(value)
  } catch {
    return undefined
  }
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} no válido.`)
  return value.trim()
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${label} no válido.`)
  }
  return value as string[]
}

function requireInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`${label} no válido.`)
  return value
}

function optionalInteger(value: unknown): number | undefined {
  if (value === undefined) return undefined
  return requireInteger(value, 'Marca de tiempo')
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error('Dispositivo no válido.')
  return value
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  if (res.writableEnded) return
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  })
  res.end(body)
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new Error('El cuerpo de la petición es demasiado grande.')
    chunks.push(buffer)
  }
  if (size === 0) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('El cuerpo de la petición no es JSON válido.')
  }
  if (!isRecord(parsed)) throw new Error('El cuerpo de la petición no es un objeto.')
  return parsed
}

export interface LibraryServerApp {
  name: string
  version: string
}

/**
 * Servidor HTTP + WebSocket que expone la misma biblioteca del lector Electron.
 * El store sigue siendo la fuente de verdad; este servidor solo añade red.
 */
export class LibraryServer {
  private readonly store: LibraryStore
  private readonly configPath: string
  private readonly app: LibraryServerApp
  private config: ServerConfig = createDefaultServerConfig()
  private status: ServerState['status'] = 'stopped'
  private error: string | null = null
  private httpServer: ReturnType<typeof createServer> | null = null
  private wss: WebSocketServer | null = null
  private readonly clients = new Set<WebSocket>()
  private readonly alive = new WeakMap<WebSocket, boolean>()
  private watchdog: NodeJS.Timeout | null = null
  private watcher: FSWatcher | null = null
  private rescanTimer: NodeJS.Timeout | null = null
  private scanning = false
  private unsubscribeStore: (() => void) | null = null
  private readonly stateListeners = new Set<(state: ServerState) => void>()

  constructor(store: LibraryStore, configPath: string, app: LibraryServerApp) {
    this.store = store
    this.configPath = configPath
    this.app = app
  }

  async load(): Promise<void> {
    this.config = await loadServerConfig(this.configPath)
    await this.save()
    if (!this.unsubscribeStore) {
      this.unsubscribeStore = this.store.onChange((event) => {
        if (event.type === 'progress') {
          this.broadcast({ type: 'progress', update: event.update })
        } else {
          this.broadcast({ type: 'library', state: event.state })
        }
      })
    }
  }

  getConfig(): ServerConfig {
    return { ...this.config }
  }

  getState(): ServerState {
    const { urls, tailscaleUrl, tailscaleActive } = this.urls()
    return {
      status: this.status,
      enabled: this.config.enabled,
      port: this.config.port,
      urls: this.status === 'running' ? urls : [],
      clients: this.clients.size,
      error: this.error,
      libraryRoot: this.config.libraryRoot,
      autoScan: this.config.autoScan,
      token: this.config.token,
      deviceId: this.config.deviceId,
      tailscaleUrl: this.status === 'running' ? tailscaleUrl : null,
      tailscaleActive: this.status === 'running' ? tailscaleActive : false
    }
  }

  onState(listener: (state: ServerState) => void): () => void {
    this.stateListeners.add(listener)
    listener(this.getState())
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  async start(): Promise<ServerState> {
    this.config.enabled = true
    await this.save()
    await this.openHttp()
    this.emitState()
    return this.getState()
  }

  async stop(): Promise<ServerState> {
    this.config.enabled = false
    await this.save()
    await this.closeHttp()
    this.emitState()
    return this.getState()
  }

  async updateConfig(patch: ServerConfigPatch): Promise<ServerState> {
    const next: ServerConfig = { ...this.config }

    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled)
    if (patch.autoScan !== undefined) next.autoScan = Boolean(patch.autoScan)

    if (patch.port !== undefined) {
      if (
        !Number.isInteger(patch.port) ||
        patch.port < MIN_SERVER_PORT ||
        patch.port > MAX_SERVER_PORT
      ) {
        throw new Error(`El puerto debe estar entre ${MIN_SERVER_PORT} y ${MAX_SERVER_PORT}.`)
      }
      next.port = patch.port
    }

    if (patch.token !== undefined) {
      if (typeof patch.token !== 'string' || patch.token.trim().length < 16) {
        throw new Error('El token debe tener al menos 16 caracteres.')
      }
      next.token = patch.token.trim()
    }

    if (patch.libraryRoot !== undefined) {
      if (patch.libraryRoot === null || !patch.libraryRoot.trim()) {
        next.libraryRoot = null
      } else {
        const root = patch.libraryRoot.trim()
        const info = await stat(root).catch(() => null)
        if (!info?.isDirectory()) throw new Error('La carpeta de la biblioteca no existe.')
        next.libraryRoot = root
      }
    }

    const previous = this.config
    const portChanged = next.port !== previous.port
    const rootChanged = next.libraryRoot !== previous.libraryRoot
    const tokenChanged = next.token !== previous.token
    const autoScanChanged = next.autoScan !== previous.autoScan
    const wasRunning = this.httpServer !== null && this.status === 'running'

    this.config = next
    await this.save()

    if (tokenChanged) this.closeClients('Token actualizado')

    if (!next.enabled) {
      if (this.httpServer) await this.closeHttp()
    } else if (!wasRunning || portChanged || rootChanged) {
      if (this.httpServer) await this.closeHttp()
      await this.openHttp()
    } else if (autoScanChanged) {
      await this.startWatcher()
    }

    this.emitState()
    return this.getState()
  }

  /** Cierra las conexiones sin cambiar la preferencia de arranque automático. */
  async dispose(): Promise<void> {
    await this.closeHttp()
    this.unsubscribeStore?.()
    this.unsubscribeStore = null
  }

  async rotateToken(): Promise<ServerState> {
    this.config.token = randomBytes(32).toString('hex')
    await this.save()
    this.closeClients('Token actualizado')
    this.emitState()
    return this.getState()
  }

  async setLibraryRoot(root: string | null): Promise<ServerState> {
    return this.updateConfig({ libraryRoot: root })
  }

  async rescan(): Promise<LibraryScanReport> {
    const root = this.config.libraryRoot
    if (!root) {
      return { imported: 0, updated: 0, skipped: 0, errors: ['No hay una carpeta de biblioteca configurada.'] }
    }
    if (this.scanning) {
      return { imported: 0, updated: 0, skipped: 0, errors: ['Ya hay un escaneo en curso.'] }
    }

    this.scanning = true
    try {
      const result = await scanLibraryRoot(
        { store: this.store, cacheDir: this.store.cacheDir },
        root
      )
      return {
        imported: result.mangas.length,
        updated: result.updated,
        skipped: result.skipped,
        errors: result.errors
      }
    } catch (error) {
      return {
        imported: 0,
        updated: 0,
        skipped: 0,
        errors: [error instanceof Error ? error.message : 'No se pudo escanear la biblioteca.']
      }
    } finally {
      this.scanning = false
    }
  }

  broadcast(event: ServerEvent): void {
    const payload = JSON.stringify(this.rewriteEvent(event))
    for (const client of this.clients) {
      if (client.readyState !== WebSocket.OPEN) continue
      try {
        client.send(payload)
      } catch {
        // El cliente se limpiará en su evento close/error.
      }
    }
  }

  private async save(): Promise<void> {
    await saveServerConfig(this.configPath, this.config)
  }

  private emitState(): void {
    const state = this.getState()
    for (const listener of this.stateListeners) {
      try {
        listener(state)
      } catch (error) {
        console.error('Error en un suscriptor del servidor:', error)
      }
    }
  }

  private urls(): { urls: string[]; tailscaleUrl: string | null; tailscaleActive: boolean } {
    const urls = new Set<string>([`http://localhost:${this.config.port}`])
    let tailscaleUrl: string | null = null
    for (const entries of Object.values(networkInterfaces())) {
      for (const entry of entries ?? []) {
        if (entry.family !== 'IPv4') continue
        const isTailscale = this.isTailscaleIP(entry.address)
        // Aceptar: IPv4 no interna O IPv4 Tailscale (aunque sea 'internal' para Node.js)
        if (!entry.internal || isTailscale) {
          const url = `http://${entry.address}:${this.config.port}`
          urls.add(url)
          if (isTailscale) {
            tailscaleUrl = url
          }
        }
      }
    }
    return { urls: [...urls], tailscaleUrl, tailscaleActive: !!tailscaleUrl }
  }

  private isTailscaleIP(ip: string): boolean {
    // Tailscale: 100.64.0.0/10 → 100.64.0.0 a 100.127.255.255
    const parts = ip.split('.').map(Number)
    if (parts.length !== 4) return false
    return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127
  }

  private async openHttp(): Promise<void> {
    if (this.httpServer) return

    this.status = 'starting'
    this.error = null
    this.emitState()

    const server = createServer((req, res) => {
      void this.handleRequest(req, res)
    })
    const wss = new WebSocketServer({ noServer: true })
    this.httpServer = server
    this.wss = wss

    wss.on('connection', (socket) => this.handleSocket(socket))
    server.on('upgrade', (req, socket, head) => this.handleUpgrade(req, socket, head))
    server.on('error', (error) => {
      this.error = error.message
      this.status = 'error'
      this.emitState()
    })

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error): void => reject(error)
        server.once('error', onError)
        server.listen(this.config.port, '0.0.0.0', () => {
          server.removeListener('error', onError)
          resolve()
        })
      })
    } catch (error) {
      this.error =
        error instanceof Error ? error.message : 'No se pudo iniciar el servidor local.'
      this.status = 'error'
      this.httpServer = null
      this.wss = null
      try {
        wss.close()
        server.close()
      } catch {
        // Ignorar errores al cerrar un servidor que nunca llegó a escuchar.
      }
      this.emitState()
      return
    }

    this.status = 'running'
    this.emitState()
    this.startWatchdog()
    void this.startWatcher()
  }

  private async closeHttp(): Promise<void> {
    await this.stopWatcher()
    this.stopWatchdog()
    this.closeClients('Servidor detenido')

    const wss = this.wss
    const server = this.httpServer
    this.wss = null
    this.httpServer = null

    if (wss) {
      await new Promise<void>((resolve) => {
        try {
          wss.close(() => resolve())
        } catch {
          resolve()
        }
      })
    }

    if (server) {
      await new Promise<void>((resolve) => {
        try {
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
          server.close(() => resolve())
        } catch {
          resolve()
        }
      })
    }

    this.status = 'stopped'
    this.error = null
    this.emitState()
  }

  private parseUrl(req: IncomingMessage): URL {
    return new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  }

  private isAuthorized(req: IncomingMessage, url: URL): boolean {
    const header = req.headers.authorization
    const candidate = header?.startsWith('Bearer ')
      ? header.slice('Bearer '.length).trim()
      : url.searchParams.get('token')
    if (!candidate) return false
    return safeEqual(candidate, this.config.token)
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    try {
      const url = this.parseUrl(req)
      if (url.pathname !== '/ws' || !this.isAuthorized(req, url) || !this.wss) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss?.emit('connection', ws, req)
      })
    } catch {
      socket.destroy()
    }
  }

  private handleSocket(socket: WebSocket): void {
    this.clients.add(socket)
    this.alive.set(socket, true)

    this.send(socket, {
      type: 'hello',
      state: this.rewriteState(this.store.getPublicState()),
      server: { name: this.app.name, version: this.app.version }
    })

    socket.on('message', (data) => {
      try {
        const message = JSON.parse(String(data)) as { type?: unknown }
        if (message.type === 'ping') this.send(socket, { type: 'pong', at: Date.now() })
      } catch {
        // Mensajes no válidos se ignoran.
      }
    })
    socket.on('pong', () => this.alive.set(socket, true))
    socket.on('close', () => {
      this.clients.delete(socket)
      this.emitState()
    })
    socket.on('error', () => {
      this.clients.delete(socket)
      this.emitState()
    })

    this.emitState()
  }

  private send(socket: WebSocket, event: ServerEvent): void {
    if (socket.readyState !== WebSocket.OPEN) return
    try {
      socket.send(JSON.stringify(event))
    } catch {
      // La conexión se cerrará por su propio evento de error.
    }
  }

  private closeClients(reason: string): void {
    for (const client of this.clients) {
      try {
        client.close(1000, reason)
      } catch {
        client.terminate()
      }
    }
    this.clients.clear()
    this.emitState()
  }

  private startWatchdog(): void {
    this.stopWatchdog()
    this.watchdog = setInterval(() => {
      for (const client of this.clients) {
        if (this.alive.get(client) === false) {
          client.terminate()
          this.clients.delete(client)
          continue
        }
        this.alive.set(client, false)
        try {
          client.ping()
        } catch {
          // Se limpiará en el siguiente ciclo o con el evento close.
        }
      }
    }, WATCHDOG_MS)
  }

  private stopWatchdog(): void {
    if (!this.watchdog) return
    clearInterval(this.watchdog)
    this.watchdog = null
  }

  private async startWatcher(): Promise<void> {
    await this.stopWatcher()
    const root = this.config.libraryRoot
    if (!root || !this.config.autoScan || this.status !== 'running') return

    try {
      const { watch } = await import('chokidar')
      const watcher = watch(root, {
        ignoreInitial: true,
        depth: 4,
        ignored: (candidate: string) => {
          const relative = candidate.startsWith(root) ? candidate.slice(root.length) : candidate
          return relative
            .split(/[\\/]/)
            .some((part) => part === '__MACOSX' || (part.startsWith('.') && part !== '.'))
        }
      })
      watcher.on('all', () => this.scheduleRescan())
      watcher.on('error', (error) => {
        console.error('Error vigilando la biblioteca:', error)
      })
      this.watcher = watcher
    } catch (error) {
      console.error('No se pudo iniciar el vigilante de la biblioteca:', error)
    }
  }

  private async stopWatcher(): Promise<void> {
    if (this.rescanTimer) {
      clearTimeout(this.rescanTimer)
      this.rescanTimer = null
    }
    const watcher = this.watcher
    this.watcher = null
    if (watcher) await watcher.close().catch(() => undefined)
  }

  private scheduleRescan(): void {
    if (this.rescanTimer) clearTimeout(this.rescanTimer)
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null
      void this.rescan().catch((error) => {
        console.error('No se pudo reescanear la biblioteca:', error)
      })
    }, RESCAN_DEBOUNCE_MS)
  }

  private rewriteManga(manga: Manga): Manga {
    return {
      ...manga,
      coverUrl: manga.coverUrl ? `/api/cover/${encodeURIComponent(manga.id)}` : null
    }
  }

  private rewriteState(state: LibraryState): LibraryState {
    const { tailscaleUrl, tailscaleActive } = this.urls()
    return {
      ...state,
      mangas: state.mangas.map((manga) => this.rewriteManga(manga)),
      tailscaleUrl,
      tailscaleActive
    }
  }

  private rewriteUpdate(update: ProgressUpdate): ProgressUpdate {
    return { ...update, manga: this.rewriteManga(update.manga) }
  }

  private rewriteEvent(event: ServerEvent): ServerEvent {
    if (event.type === 'library') {
      return { type: 'library', state: this.rewriteState(event.state) }
    }
    if (event.type === 'progress') {
      return { type: 'progress', update: this.rewriteUpdate(event.update) }
    }
    return event
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-headers', 'Authorization, Content-Type')
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS')

    try {
      const url = this.parseUrl(req)
      const method = req.method ?? 'GET'

      if (method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }

      if (url.pathname === '/api/health') {
        sendJson(res, 200, { ok: true, name: this.app.name, version: this.app.version })
        return
      }

      if (!url.pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'No encontrado.' })
        return
      }

      if (!this.isAuthorized(req, url)) {
        sendJson(res, 401, { error: 'Token no válido.' })
        return
      }

      const parts = url.pathname.split('/').filter(Boolean)
      const resource = parts[1]
      const id = decodePart(parts[2])
      const id2 = decodePart(parts[3])
      const id3 = decodePart(parts[4])

      if (resource === 'state' && method === 'GET') {
        sendJson(res, 200, this.rewriteState(this.store.getPublicState()))
        return
      }

      if (resource === 'manga' && id && method === 'GET') {
        if (!this.store.getStoredManga(id)) {
          sendJson(res, 404, { error: 'Manga no encontrado.' })
          return
        }
        sendJson(res, 200, this.rewriteManga(this.store.getPublicManga(id)))
        return
      }

      if (resource === 'chapter' && id && id2 && method === 'GET') {
        sendJson(res, 200, this.store.getChapterContent(id, id2))
        return
      }

      if (resource === 'cover' && id && method === 'GET') {
        const source = this.store.getCoverSource(id)
        if (!source) {
          sendJson(res, 404, { error: 'Portada no encontrada.' })
          return
        }
        await ensurePageReady(source)
        await sendFile(res, source.file)
        return
      }

      if (resource === 'page' && id && id2 && id3 !== undefined && method === 'GET') {
        const index = Number(id3)
        if (!Number.isInteger(index)) {
          sendJson(res, 400, { error: 'Página no válida.' })
          return
        }
        const source = this.store.getPageSource(id, id2, index)
        if (!source) {
          sendJson(res, 404, { error: 'Página no encontrada.' })
          return
        }
        await ensurePageReady(source)
        await sendFile(res, source.file)
        return
      }

      if (resource === 'progress' && method === 'POST') {
        const body = await readJson(req)
        const mangaId = requireString(body.mangaId, 'Manga')
        const chapterId = requireString(body.chapterId, 'Capítulo')
        const page = requireInteger(body.page, 'Página')
        const update = this.store.saveProgress(mangaId, chapterId, page, {
          updatedAt: optionalInteger(body.updatedAt),
          deviceId: optionalString(body.deviceId),
          onlyIfNewer: true
        })
        sendJson(res, 200, this.rewriteUpdate(update))
        return
      }

      if (resource === 'favorite' && id && method === 'POST') {
        await this.store.toggleFavorite(id)
        sendJson(res, 200, this.rewriteState(this.store.getPublicState()))
        return
      }

      if (resource === 'manga' && id && id2 === 'status' && method === 'PUT') {
        const body = await readJson(req)
        const status = requireString(body.status, 'Estado')
        if (!isMangaStatus(status)) throw new Error('Estado de lectura no válido.')
        const manga = await this.store.setMangaStatus(id, status)
        sendJson(res, 200, this.rewriteManga(manga))
        return
      }

      if (resource === 'settings' && (method === 'PUT' || method === 'POST')) {
        const body = await readJson(req)
        const settings = await this.store.updateSettings(body as Partial<Settings>)
        sendJson(res, 200, settings)
        return
      }

      if (resource === 'collections' && method === 'GET') {
        sendJson(res, 200, this.store.getPublicState().collections)
        return
      }

      if (resource === 'collections' && method === 'POST' && !id) {
        const body = await readJson(req)
        await this.store.createCollection(requireString(body.name, 'Nombre'))
        sendJson(res, 201, this.rewriteState(this.store.getPublicState()))
        return
      }

      if (resource === 'collections' && method === 'DELETE' && id) {
        await this.store.deleteCollection(id)
        sendJson(res, 200, this.rewriteState(this.store.getPublicState()))
        return
      }

      if (resource === 'manga' && method === 'PUT' && id && id2 === 'collections') {
        const body = await readJson(req)
        await this.store.setMangaCollections(id, requireStringArray(body.collectionIds, 'Colecciones'))
        sendJson(res, 200, this.rewriteState(this.store.getPublicState()))
        return
      }

      if (resource === 'scan' && method === 'POST') {
        sendJson(res, 200, await this.rescan())
        return
      }

      if (resource === 'scan' && method === 'GET') {
        sendJson(res, 200, { scanning: this.scanning, root: this.config.libraryRoot })
        return
      }

      sendJson(res, 404, { error: 'Ruta no encontrada.' })
    } catch (error) {
      console.error('Error atendiendo una petición:', error)
      if (res.headersSent) {
        res.destroy()
        return
      }
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : 'Petición no válida.'
      })
    }
  }
}
