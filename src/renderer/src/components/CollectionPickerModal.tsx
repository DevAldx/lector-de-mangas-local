import { useMemo, useState, type ReactElement } from 'react'
import { Loader2, Search } from 'lucide-react'
import { naturalCompare, normalizeForSearch } from '../../../shared/text'
import type { Collection, Manga } from '../../../shared/types'
import { useLibrary } from '../state/LibraryProvider'
import { Modal } from './Modal'

interface CollectionPickerModalProps {
  collection: Collection
  mangas: Manga[]
  onClose: () => void
}

export function CollectionPickerModal({
  collection,
  mangas,
  onClose
}: CollectionPickerModalProps): ReactElement {
  const { setMangaCollections } = useLibrary()
  const [selected, setSelected] = useState(() => new Set(collection.mangaIds))
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  const visibleMangas = useMemo(() => {
    const term = normalizeForSearch(search)
    return [...mangas]
      .filter((manga) => (term ? normalizeForSearch(manga.title).includes(term) : true))
      .sort((a, b) => naturalCompare(a.title, b.title))
  }, [mangas, search])

  const selectedCount = mangas.filter((manga) => selected.has(manga.id)).length

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current)
      for (const manga of visibleMangas) next.add(manga.id)
      return next
    })
  }

  const deselectAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current)
      for (const manga of visibleMangas) next.delete(manga.id)
      return next
    })
  }

  const hasVisibleSelection = visibleMangas.some((manga) => selected.has(manga.id))

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    const changes = mangas.filter(
      (manga) => selected.has(manga.id) !== collection.mangaIds.includes(manga.id)
    )
    for (const manga of changes) {
      const withoutCollection = manga.collectionIds.filter((id) => id !== collection.id)
      const next = selected.has(manga.id) ? [...withoutCollection, collection.id] : withoutCollection
      await setMangaCollections(manga.id, next)
    }
    setSaving(false)
    onClose()
  }

  return (
    <Modal
      title="Añadir mangas"
      description={`Marca los mangas de tu biblioteca que quieres incluir en «${collection.name}».`}
      onClose={saving ? () => undefined : onClose}
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="button button-primary" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 size={15} className="is-spinning" /> : null}
            Guardar cambios
          </button>
        </>
      }
    >
      <div className="picker-toolbar">
        <div className="search-box">
          <Search size={15} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar en tu biblioteca…"
            aria-label="Buscar mangas para la colección"
            spellCheck={false}
            autoFocus
          />
        </div>
        <span className="picker-count">
          {selectedCount} {selectedCount === 1 ? 'seleccionado' : 'seleccionados'}
        </span>
      </div>

      <div className="picker-bulk">
        <button
          type="button"
          className="picker-bulk-button"
          onClick={selectAllVisible}
          disabled={visibleMangas.length === 0}
          title="Selecciona todos los mangas que se muestran"
        >
          Seleccionar todos
        </button>
        <button
          type="button"
          className="picker-bulk-button"
          onClick={deselectAllVisible}
          disabled={!hasVisibleSelection}
          title="Quita la selección de los mangas que se muestran"
        >
          Deseleccionar todos
        </button>
      </div>

      {mangas.length === 0 ? (
        <p className="collection-picker-empty">
          Tu biblioteca está vacía. Importa mangas para poder añadirlos a una colección.
        </p>
      ) : visibleMangas.length === 0 ? (
        <p className="collection-picker-empty">
          No hay mangas que coincidan con «{search.trim()}».
        </p>
      ) : (
        <div className="picker-list">
          {visibleMangas.map((manga) => (
            <label key={manga.id} className="picker-row">
              <input
                type="checkbox"
                checked={selected.has(manga.id)}
                onChange={() => toggle(manga.id)}
              />
              <span className="picker-cover">
                {manga.coverUrl ? <img src={manga.coverUrl} alt="" /> : null}
              </span>
              <span className="picker-info">
                <span className="picker-title">{manga.title}</span>
                <span className="picker-meta">
                  {manga.chapters.length} {manga.chapters.length === 1 ? 'capítulo' : 'capítulos'}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  )
}
