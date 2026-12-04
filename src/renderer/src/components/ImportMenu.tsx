import { useEffect, useRef, useState, type ReactElement } from 'react'
import { ChevronDown, FileArchive, FileText, FolderOpen, Loader2, Upload } from 'lucide-react'

export type ImportKind = 'archives' | 'pdfs' | 'folders'

interface ImportMenuProps {
  busy: boolean
  onImport: (kind: ImportKind) => void
}

export function ImportMenu({ busy, onImport }: ImportMenuProps): ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (busy) setOpen(false)
  }, [busy])

  const choose = (kind: ImportKind) => {
    setOpen(false)
    onImport(kind)
  }

  return (
    <div className="import-wrap" ref={wrapRef}>
      <button
        className="import-button"
        onClick={() => setOpen((value) => !value)}
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {busy ? <Loader2 size={15} className="is-spinning" /> : <Upload size={15} />}
        <span>{busy ? 'Importando…' : 'Importar'}</span>
        {!busy ? <ChevronDown size={14} className="chevron" /> : null}
      </button>

      {open ? (
        <div className="import-menu" role="menu">
          <button className="menu-item" role="menuitem" onClick={() => choose('archives')}>
            <FileArchive size={17} />
            <span className="menu-item-text">
              <span className="menu-item-title">Archivos CBZ / ZIP</span>
              <span className="menu-item-hint">Uno o varios cómics comprimidos</span>
            </span>
          </button>
          <button className="menu-item" role="menuitem" onClick={() => choose('pdfs')}>
            <FileText size={17} />
            <span className="menu-item-text">
              <span className="menu-item-title">Archivos PDF</span>
              <span className="menu-item-hint">Uno o varios mangas en PDF</span>
            </span>
          </button>
          <button className="menu-item" role="menuitem" onClick={() => choose('folders')}>
            <FolderOpen size={17} />
            <span className="menu-item-text">
              <span className="menu-item-title">Carpeta de manga</span>
              <span className="menu-item-hint">Imágenes o capítulos en subcarpetas</span>
            </span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
