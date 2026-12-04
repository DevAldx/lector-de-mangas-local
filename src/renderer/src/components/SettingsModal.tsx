import type { ReactElement } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  GalleryHorizontal,
  RefreshCw,
  RotateCcw,
  Rows3,
  Sparkles
} from 'lucide-react'
import { ACCENT_PRESETS } from '../../../shared/api'
import type { UpdateState } from '../../../shared/types'
import { useLibrary } from '../state/LibraryProvider'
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
  const { info, update, check, download, install, openReleases } = useUpdates()
  if (!state) return <></>

  const { settings } = state
  const status = update?.status ?? 'idle'
  const version = update?.currentVersion ?? info?.version ?? null
  const busy = status === 'checking' || status === 'downloading'
  const canCheck = status === 'idle' || status === 'not-available' || status === 'error'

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
