import { useState, type FormEvent, type ReactElement } from 'react'
import { Loader2 } from 'lucide-react'
import { useLibrary } from '../state/LibraryProvider'
import { Modal } from './Modal'

interface CreateCollectionModalProps {
  onClose: () => void
}

export function CreateCollectionModal({ onClose }: CreateCollectionModalProps): ReactElement {
  const { createCollection } = useLibrary()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Escribe un nombre para la colección.')
      return
    }
    if (busy) return
    setBusy(true)
    const result = await createCollection(cleanName)
    setBusy(false)
    if (result.ok) onClose()
    else setError(result.error)
  }

  return (
    <Modal
      title="Nueva colección"
      description="Agrupa mangas por género, autor o cualquier criterio que quieras."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button className="button button-primary" form="collection-form" type="submit" disabled={busy}>
            {busy ? <Loader2 size={15} className="is-spinning" /> : null}
            Crear colección
          </button>
        </>
      }
    >
      <form id="collection-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="field-label" htmlFor="collection-name">
          Nombre
        </label>
        <input
          id="collection-name"
          className="text-input"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            if (error) setError(null)
          }}
          placeholder="Ej. Shōnen, Tomos favoritos…"
          maxLength={60}
          autoFocus
        />
        {error ? <p className="form-error">{error}</p> : null}
      </form>
    </Modal>
  )
}
