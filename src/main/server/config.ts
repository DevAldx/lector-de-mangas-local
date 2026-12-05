import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ServerConfig } from '../../shared/types'

export const DEFAULT_SERVER_PORT = 47821
export const MIN_SERVER_PORT = 1024
export const MAX_SERVER_PORT = 65535

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function createDefaultServerConfig(): ServerConfig {
  return {
    enabled: false,
    port: DEFAULT_SERVER_PORT,
    token: randomBytes(32).toString('hex'),
    libraryRoot: null,
    autoScan: true,
    deviceId: randomUUID()
  }
}

export function sanitizeServerConfig(value: unknown): ServerConfig {
  const raw = isRecord(value) ? value : {}
  const fallback = createDefaultServerConfig()

  const port =
    typeof raw.port === 'number' &&
    Number.isInteger(raw.port) &&
    raw.port >= MIN_SERVER_PORT &&
    raw.port <= MAX_SERVER_PORT
      ? raw.port
      : fallback.port

  const token =
    typeof raw.token === 'string' && raw.token.trim().length >= 16
      ? raw.token.trim()
      : fallback.token

  const deviceId =
    typeof raw.deviceId === 'string' && raw.deviceId.trim()
      ? raw.deviceId.trim()
      : fallback.deviceId

  let libraryRoot: string | null = null
  if (typeof raw.libraryRoot === 'string' && raw.libraryRoot.trim()) {
    const candidate = raw.libraryRoot.trim()
    if (existsSync(candidate) && statSync(candidate).isDirectory()) libraryRoot = candidate
  }

  return {
    enabled: raw.enabled === true,
    port,
    token,
    libraryRoot,
    autoScan: raw.autoScan !== false,
    deviceId
  }
}

export async function loadServerConfig(file: string): Promise<ServerConfig> {
  try {
    const raw = await readFile(file, 'utf8')
    return sanitizeServerConfig(JSON.parse(raw))
  } catch {
    return createDefaultServerConfig()
  }
}

export async function saveServerConfig(file: string, config: ServerConfig): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(config, null, 2), 'utf8')
}
