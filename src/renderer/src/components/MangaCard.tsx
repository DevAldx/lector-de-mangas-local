import type { ReactElement } from 'react'
import { BookOpen, Heart, MoreHorizontal } from 'lucide-react'
import { MANGA_STATUSES, MANGA_STATUS_LABELS } from '../../../shared/api'
import type { Manga, MangaStatus } from '../../../shared/types'
import { readingPercent } from '../lib/format'

interface MangaCardProps {
  manga: Manga
  onOpen: (manga: Manga) => void
  onOptions: (manga: Manga) => void
  onStatusChange: (manga: Manga, status: MangaStatus) => void
}

export function MangaCard({
  manga,
  onOpen,
  onOptions,
  onStatusChange
}: MangaCardProps): ReactElement {
  const percent = readingPercent(manga.lastRead)
  const meta = manga.lastRead ? `${manga.lastRead.chapterTitle} · ${percent}%` : 'Sin leer'

  return (
    <article
      className="manga-card"
      role="button"
      tabIndex={0}
      onClick={() => onOpen(manga)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(manga)
        }
      }}
      aria-label={`Abrir ${manga.title}`}
    >
      <div className="manga-cover">
        {manga.coverUrl ? (
          <img src={manga.coverUrl} alt={`Portada de ${manga.title}`} loading="lazy" decoding="async" />
        ) : (
          <div className="cover-placeholder">
            <BookOpen size={28} strokeWidth={1.4} />
          </div>
        )}

        {manga.favorite ? (
          <span className="favorite-badge" title="Favorito">
            <Heart size={13} fill="currentColor" />
          </span>
        ) : null}

        <select
          className="status-chip"
          data-status={manga.status}
          value={manga.status}
          onChange={(event) => onStatusChange(manga, event.target.value as MangaStatus)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          aria-label={`Estado de lectura de ${manga.title}`}
          title="Cambiar estado de lectura"
        >
          {MANGA_STATUSES.map((status) => (
            <option key={status} value={status}>
              {MANGA_STATUS_LABELS[status]}
            </option>
          ))}
        </select>

        <button
          className="card-options"
          onClick={(event) => {
            event.stopPropagation()
            onOptions(manga)
          }}
          onKeyDown={(event) => event.stopPropagation()}
          aria-label={`Opciones de ${manga.title}`}
          title="Opciones"
        >
          <MoreHorizontal size={15} />
        </button>

        {manga.lastRead ? (
          <div className="cover-progress" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
        ) : null}
      </div>

      <div className="card-info">
        <div className="card-title" title={manga.title}>
          {manga.title}
        </div>
        <div className="card-meta" title={meta}>
          {meta}
        </div>
      </div>
    </article>
  )
}
