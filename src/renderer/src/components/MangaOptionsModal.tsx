import type { ReactElement } from 'react'
import { Heart, Trash2 } from 'lucide-react'
import { MANGA_STATUSES, MANGA_STATUS_LABELS } from '../../../shared/api'
import type { Collection, Manga, MangaStatus } from '../../../shared/types'
import { useLibrary } from '../state/LibraryProvider'
import { Modal } from './Modal'

interface MangaOptionsModalProps {
  manga: Manga
  collections: Collection[]
  onClose: () => void
  onRemove: (manga: Manga) => void
}

export function MangaOptionsModal({
  manga,
  collections,
  onClose,
  onRemove
}: MangaOptionsModalProps): ReactElement {
  const { toggleFavorite, setMangaStatus, setMangaCollections } = useLibrary()

  return (
    <Modal
      title="Opciones del manga"
      onClose={onClose}
      footer={
        <>
          <button className="button button-ghost-danger" onClick={() => onRemove(manga)}>
            <Trash2 size={14} />
            Quitar de la biblioteca
          </button>
          <button className="button button-secondary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      <div className="manga-summary">
        <div className="manga-summary-cover">
          {manga.coverUrl ? <img src={manga.coverUrl} alt="" /> : null}
        </div>
        <div className="manga-summary-info">
          <div className="manga-summary-title">{manga.title}</div>
          <div className="manga-summary-meta">
            {manga.chapters.length} {manga.chapters.length === 1 ? 'capítulo' : 'capítulos'}
            {manga.lastRead ? ` · Leído hasta ${Math.round(((manga.lastRead.page + 1) / manga.lastRead.pageCount) * 100)}%` : ''}
          </div>
        </div>
      </div>

      <button
        className="option-row option-row-button"
        role="switch"
        aria-checked={manga.favorite}
        onClick={() => void toggleFavorite(manga.id)}
      >
        <Heart size={16} fill={manga.favorite ? 'currentColor' : 'none'} style={{ color: manga.favorite ? 'var(--accent)' : 'var(--text-muted)' }} />
        <span className="option-label">Favorito</span>
        <span className={`switch ${manga.favorite ? 'on' : ''}`} aria-hidden="true" />
      </button>

      <div className="status-picker">
        <p className="collection-picker-title">Estado de lectura</p>
        <div className="status-options" role="radiogroup" aria-label="Estado de lectura">
          {MANGA_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              role="radio"
              aria-checked={manga.status === status}
              className={`status-option ${manga.status === status ? 'is-active' : ''}`}
              data-status={status}
              onClick={() => void setMangaStatus(manga.id, status as MangaStatus)}
            >
              <span className="status-dot" aria-hidden="true" />
              {MANGA_STATUS_LABELS[status]}
            </button>
          ))}
        </div>
      </div>

      <div className="collection-picker">
        <p className="collection-picker-title">Colecciones</p>
        {collections.length === 0 ? (
          <p className="collection-picker-empty">
            Todavía no hay colecciones. Créalas desde el panel lateral.
          </p>
        ) : (
          collections.map((collection) => {
            const checked = manga.collectionIds.includes(collection.id)
            return (
              <label key={collection.id} className="check-row">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    const next = checked
                      ? manga.collectionIds.filter((id) => id !== collection.id)
                      : [...manga.collectionIds, collection.id]
                    void setMangaCollections(manga.id, next)
                  }}
                />
                <span>{collection.name}</span>
              </label>
            )
          })
        )}
      </div>
    </Modal>
  )
}
