import { useEffect, useState, type ReactElement } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import appIcon from '../../../../build/icon.png'

export function TitleBar(): ReactElement {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    let active = true
    window.mangaAPI
      .getWindowState()
      .then((state) => {
        if (active) setMaximized(state.maximized)
      })
      .catch(() => undefined)

    const unsubscribe = window.mangaAPI.onWindowState((state) => setMaximized(state.maximized))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return (
    <header
      className="titlebar"
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest('button')) return
        window.mangaAPI.toggleMaximize()
      }}
    >
      <div className="titlebar-brand">
        <img src={appIcon} alt="" aria-hidden="true" />
        <span>Manga Reader</span>
      </div>
      <div className="titlebar-controls">
        <button
          className="titlebar-button"
          onClick={() => window.mangaAPI.minimize()}
          aria-label="Minimizar"
          title="Minimizar"
        >
          <Minus size={14} />
        </button>
        <button
          className="titlebar-button"
          onClick={() => window.mangaAPI.toggleMaximize()}
          aria-label={maximized ? 'Restaurar' : 'Maximizar'}
          title={maximized ? 'Restaurar' : 'Maximizar'}
        >
          {maximized ? <Copy size={13} /> : <Square size={12} />}
        </button>
        <button
          className="titlebar-button is-close"
          onClick={() => window.mangaAPI.closeWindow()}
          aria-label="Cerrar"
          title="Cerrar"
        >
          <X size={15} />
        </button>
      </div>
    </header>
  )
}
