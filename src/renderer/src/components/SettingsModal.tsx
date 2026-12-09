import { useEffect, useState, type ReactElement } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  GalleryHorizontal,
  Globe,
  KeyRound,
  Power,
  RefreshCw,
  RotateCcw,
  Rows3,
  ScanLine,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2
} from 'lucide-react'
import { ACCENT_PRESETS } from '../../../shared/api'
import type { UpdateState } from '../../../shared/types'
import { useLibrary } from '../state/LibraryProvider'
import { useServer } from '../state/ServerProvider'
import { useToast } from '../state/ToastProvider'
import { useUpdates } from '../state/UpdateProvider'
import { Modal } from './Modal'

interface SettingsModalProps {
  onClose: () => void
}

function versionLabel(version: string | null): string {
  return version ? `v${version}` : ''
}

function updateMessage(update: UpdateState | null): string {
  if (!update) return 'Comprobando el estado de las actualizaciones…'
  switch (update.status) {
    case 'disabled':
      return update.message ?? 'Las actualizaciones no están disponibles en esta versión.'
    case 'checking':
      return 'Buscando una versión nueva en GitHub…'
    case 'not-available':
      return 'Ya tienes la última versión publicada.'
    case 'available':
      return `La versión ${versionLabel(update.availableVersion)} ya está disponible.`
    case 'downloading':
      return `Descargando la actualización… ${update.progress} %`
    case 'downloaded':
      return `La versión ${versionLabel(update.availableVersion)} está lista para instalarse.`
    case 'error':
      return update.message ?? 'No se pudo comprobar la actualización.'
    default:
      return 'Puedes buscar actualizaciones cuando quieras.'
  }
}

function UpdateIcon({ status }: { status: UpdateState['status'] }): ReactElement {
  if (status === 'error') return <AlertCircle size={15} />
  if (status === 'available') return <Sparkles size={15} />
  if (status === 'downloaded' || status === 'not-available') return <CheckCircle2 size={15} />
  return <RefreshCw size={15} />
}

export function SettingsModal({ onClose }: SettingsModalProps): ReactElement {
  const { state, updateSettings } = useLibrary()
  const server = useServer()
  const { showToast } = useToast()
  const { info, update, check, download, install, openReleases } = useUpdates()
  const [portDraft, setPortDraft] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [clearingUpdateCache, setClearingUpdateCache] = useState(false)

  const serverState = server.state
  const serverRunning = serverState?.status === 'running'

  useEffect(() => {
    if (serverState) setPortDraft(String(serverState.port))
  }, [serverState?.port])

  if (!state) return <></>

  const { settings } = state
  const status = update?.status ?? 'idle'
  const version = update?.currentVersion ?? info?.version ?? null
  const busy = status === 'checking' || status === 'downloading'
  const canCheck = status === 'idle' || status === 'not-available' || status === 'error'
  const canClearUpdateCache = Boolean(update && !update.portable && status !== 'disabled')

  const applyPort = (): void => {
    const nextPort = Number(portDraft)
    if (!Number.isInteger(nextPort) || nextPort < 1024 || nextPort > 65535) {
      showToast('El puerto debe estar entre 1024 y 65535.', 'error')
      return
    }
    void server.update({ port: nextPort })
  }

  const copyToken = (): void => {
    if (!serverState) return
    void navigator.clipboard
      .writeText(serverState.token)
      .then(() => showToast('Token copiado.', 'success'))
      .catch(() => showToast('No se pudo copiar el token.', 'error'))
  }

  const clearOldUpdateCache = async (): Promise<void> => {
    setClearingUpdateCache(true)
    try {
      await window.mangaAPI.clearUpdateCache()
      showToast('Caché de actualizaciones antiguas eliminada.', 'success')
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'No se pudo limpiar la caché de actualizaciones.',
        'error'
      )
    } finally {
      setClearingUpdateCache(false)
    }
  }

  return (
    <Modal
      title="Ajustes"
      description="Personaliza la apariencia y la forma de leer. Los cambios se guardan automáticamente."
      onClose={onClose}
      footer={
        <button className="button button-secondary" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      <section className="settings-section">
        <h3 className="settings-title">Color de acento</h3>
        <p className="settings-hint">Un toque de color para botones, progreso y elementos activos.</p>
        <div className="accent-row">
          {ACCENT_PRESETS.map((color) => (
            <button
              key={color}
              className={`swatch ${settings.accent.toLowerCase() === color ? 'active' : ''}`}
              style={{ background: color }}
              onClick={() => void updateSettings({ accent: color })}
              aria-label={`Usar color ${color}`}
              title={color}
            >
              {settings.accent.toLowerCase() === color ? <Check size={13} strokeWidth={3} /> : null}
            </button>
          ))}
          <label className="custom-color" title="Color personalizado">
            <input
              type="color"
              value={settings.accent}
              onChange={(event) => void updateSettings({ accent: event.target.value })}
              aria-label="Elegir color de acento personalizado"
            />
          </label>
          <span className="accent-hex">{settings.accent}</span>
        </div>
      </section>

      <section className="settings-section">
        <h3 className="settings-title">Modo de lectura</h3>
        <p className="settings-hint">Se usará por defecto al abrir cualquier manga.</p>
        <div className="segmented" role="group" aria-label="Modo de lectura">
          <button
            className={settings.readingMode === 'vertical' ? 'active' : ''}
            onClick={() => void updateSettings({ readingMode: 'vertical' })}
          >
            <Rows3 size={15} />
            Vertical
          </button>
          <button
            className={settings.readingMode === 'horizontal' ? 'active' : ''}
            onClick={() => void updateSettings({ readingMode: 'horizontal' })}
            title="Doble página, de derecha a izquierda"
          >
            <GalleryHorizontal size={15} />
            Manga
          </button>
        </div>
        <p className="settings-hint" style={{ margin: '10px 0 0' }}>
          El modo manga muestra la página actual a la derecha y la siguiente a la izquierda, y avanza
          de derecha a izquierda como un tomo físico.
        </p>
      </section>

      <section className="settings-section">
        <div className="server-heading">
          <div>
            <h3 className="settings-title">
              <Server size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Servidor local
            </h3>
            <p className="settings-hint">
              Comparte esta misma biblioteca con la app del iPhone en tu red local. La lectura en el
              PC funciona igual aunque el servidor esté apagado.
            </p>
          </div>
          <span className={`server-chip ${serverRunning ? 'is-online' : ''}`}>
            {serverRunning ? 'Activo' : serverState?.status === 'error' ? 'Error' : 'Apagado'}
          </span>
        </div>

        {serverState?.error ? (
          <div className="update-status is-error" role="status">
            <AlertCircle size={15} />
            <span>{serverState.error}</span>
          </div>
        ) : null}

        <div className="server-row">
          <button
            className={`button ${serverRunning ? 'button-secondary' : 'button-primary'}`}
            onClick={() => void (serverRunning ? server.stop() : server.start())}
            disabled={server.loading}
          >
            <Power size={14} />
            {serverRunning ? 'Detener servidor' : 'Iniciar servidor'}
          </button>

          <label className="server-port">
            Puerto
            <input
              className="server-port-input"
              value={portDraft}
              inputMode="numeric"
              onChange={(event) => setPortDraft(event.target.value.replace(/[^0-9]/g, ''))}
              onBlur={applyPort}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyPort()
              }}
              aria-label="Puerto del servidor"
            />
          </label>
        </div>

        {serverRunning && serverState ? (
          <div className="server-urls">
            {serverState.tailscaleActive && serverState.tailscaleUrl && (
              <div className="server-url-tailscale">
                <code className="server-url server-url--tailscale">
                  <ShieldCheck size={12} />
                  {serverState.tailscaleUrl}
                </code>
                <span className="settings-hint">
                  <Globe size={12} /> Tailscale activo — funciona en datos móviles / cualquier red
                </span>
              </div>
            )}
            <div className="server-urls-local">
              {serverState.urls
                .filter((url) => !serverState.tailscaleUrl || !url.startsWith(serverState.tailscaleUrl))
                .map((url) => (
                  <code key={url} className="server-url">
                    {url}
                  </code>
                ))}
            </div>
            <span className="settings-hint" style={{ margin: 0 }}>
              {serverState.clients} dispositivo(s) conectado(s)
              {serverState.tailscaleActive && ' · Tailscale: conectado'}
            </span>
          </div>
        ) : null}

        <div className="server-token">
          <div className="server-token-label">
            <KeyRound size={13} />
            Token de acceso
          </div>
          <div className="server-token-row">
            <code className="server-token-value">
              {showToken ? serverState?.token ?? '' : '•'.repeat(24)}
            </code>
            <button
              className="icon-button"
              onClick={() => setShowToken((value) => !value)}
              title={showToken ? 'Ocultar token' : 'Mostrar token'}
              aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
            >
              {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            <button
              className="icon-button"
              onClick={copyToken}
              title="Copiar token"
              aria-label="Copiar token"
            >
              <Copy size={14} />
            </button>
            <button
              className="button button-secondary button-small"
              onClick={() => void server.rotateToken()}
            >
              Renovar
            </button>
          </div>
          <p className="settings-hint" style={{ margin: '8px 0 0' }}>
            La app del iPhone debe incluir este token en cada petición. Renovarlo desconecta a los
            dispositivos actuales.
          </p>
        </div>

        <div className="server-library">
          <div className="server-token-label">
            <FolderOpen size={13} />
            Carpeta de mangas
          </div>
          <code className="server-root">{serverState?.libraryRoot ?? 'Sin carpeta configurada'}</code>
          <div className="server-row">
            <button
              className="button button-secondary button-small"
              onClick={() => void server.chooseLibraryRoot()}
            >
              <FolderOpen size={14} />
              Elegir carpeta
            </button>
            <button
              className="button button-secondary button-small"
              onClick={() => void server.rescan()}
              disabled={!serverState?.libraryRoot}
            >
              <ScanLine size={14} />
              Escanear
            </button>
            {serverState?.libraryRoot ? (
              <button
                className="button button-secondary button-small"
                onClick={() => void server.clearLibraryRoot()}
              >
                Quitar
              </button>
            ) : null}
          </div>
          <label className="server-toggle">
            <input
              type="checkbox"
              checked={serverState?.autoScan ?? false}
              onChange={(event) => void server.update({ autoScan: event.target.checked })}
            />
            <span>Vigilar la carpeta y añadir mangas nuevos automáticamente</span>
          </label>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-version-heading">
          <div>
            <h3 className="settings-title">Versión y actualizaciones</h3>
            <p className="settings-hint">
              Manga Reader {versionLabel(version) || '—'}
              {update?.portable ? ' · versión portable' : ''}
            </p>
          </div>
          {status === 'available' || status === 'downloaded' ? (
            <span className="update-chip">Actualización</span>
          ) : null}
        </div>

        <div
          className={`update-status ${status === 'error' ? 'is-error' : ''} ${
            status === 'available' || status === 'downloaded' ? 'is-highlight' : ''
          }`}
          role="status"
          aria-live="polite"
        >
          {busy ? (
            <span className="spinner spinner-small" aria-hidden="true" />
          ) : (
            <UpdateIcon status={status} />
          )}
          <span>{updateMessage(update)}</span>
        </div>

        {status === 'downloading' ? (
          <div
            className="update-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={update?.progress ?? 0}
          >
            <span style={{ width: `${update?.progress ?? 0}%` }} />
          </div>
        ) : null}

        <div className="update-actions">
          {status === 'downloaded' ? (
            <button className="button button-primary" onClick={install}>
              <RotateCcw size={14} />
              Reiniciar e instalar
            </button>
          ) : status === 'available' ? (
            <button className="button button-primary" onClick={() => void download()}>
              <Download size={14} />
              Descargar {versionLabel(update?.availableVersion ?? null)}
            </button>
          ) : (
            <button
              className="button button-secondary"
              onClick={() => void check()}
              disabled={!canCheck}
            >
              <RefreshCw size={14} className={status === 'checking' ? 'is-spinning' : undefined} />
              {status === 'checking' ? 'Buscando…' : 'Buscar actualización'}
            </button>
          )}
          <button className="button button-secondary" onClick={openReleases}>
            <ExternalLink size={14} />
            Ver versiones
          </button>
        </div>

        {canClearUpdateCache ? (
          <>
            <div className="update-actions">
              <button
                className="button button-secondary"
                onClick={() => void clearOldUpdateCache()}
                disabled={clearingUpdateCache || busy || status === 'downloaded'}
              >
                {clearingUpdateCache ? (
                  <span className="spinner spinner-small" aria-hidden="true" />
                ) : (
                  <Trash2 size={14} />
                )}
                Limpiar caché de actualizaciones
              </button>
            </div>
            <p className="settings-hint" style={{ margin: '8px 0 0' }}>
              Borra instaladores antiguos y temporales, pero no tus mangas ni sus páginas. No está
              disponible mientras una actualización está descargándose o lista para instalarse.
            </p>
          </>
        ) : null}
      </section>

      <section className="settings-section">
        <h3 className="settings-title">Privacidad</h3>
        <p className="settings-hint" style={{ marginBottom: 0 }}>
          La biblioteca, el progreso y las preferencias se guardan solo en este equipo. La aplicación
          funciona sin conexión; solo se conecta a GitHub si buscas una actualización.
        </p>
      </section>
    </Modal>
  )
}
