import type { ReactElement } from 'react'
import { Check, GalleryHorizontal, Rows3 } from 'lucide-react'
import { ACCENT_PRESETS } from '../../../shared/api'
import { useLibrary } from '../state/LibraryProvider'
import { Modal } from './Modal'

interface SettingsModalProps {
  onClose: () => void
}

export function SettingsModal({ onClose }: SettingsModalProps): ReactElement {
  const { state, updateSettings } = useLibrary()
  if (!state) return <></>

  const { settings } = state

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
          >
            <GalleryHorizontal size={15} />
            Horizontal
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3 className="settings-title">Privacidad</h3>
        <p className="settings-hint" style={{ marginBottom: 0 }}>
          La biblioteca, el progreso y las preferencias se guardan solo en este equipo. La aplicación
          funciona sin conexión y no necesita ninguna cuenta.
        </p>
      </section>
    </Modal>
  )
}
