import type { ReactElement } from 'react'
import { BookOpen, ChevronRight, Clock } from 'lucide-react'
import type { HistoryEntry, Manga } from '../../../shared/types'
import { formatRelativeTime } from '../lib/format'
import { useLibrary } from '../state/LibraryProvider'
import { EmptyState } from '../components/EmptyState'

interface HistoryViewProps {
  onOpenEntry: (manga: Manga, entry: HistoryEntry) => void
}

export function HistoryView({ onOpenEntry }: HistoryViewProps): ReactElement {
  const { state } = useLibrary()

  if (!state) return <div className="view" />

  const rows = state.history
    .map((entry) => {
      const manga = state.mangas.find((item) => item.id === entry.mangaId)
      const chapter = manga?.chapters.find((item) => item.id === entry.chapterId)
      if (!manga || !chapter) return null
      return { entry, manga, chapter }
    })
    .filter((row): row is { entry: HistoryEntry; manga: Manga; chapter: { id: string; title: string; pageCount: number } } => row !== null)

  return (
    <div className="view">
      <header className="view-header">
        <div className="view-title">
          <h1>Historial</h1>
          <p className="view-subtitle">
            {rows.length} {rows.length === 1 ? 'lectura reciente' : 'lecturas recientes'}
          </p>
        </div>
      </header>

      {rows.length === 0 ? (
        <EmptyState
          icon={<Clock size={26} strokeWidth={1.5} />}
          title="Aún no hay historial"
          description="Cuando empieces a leer un manga, aparecerá aquí para que puedas continuar donde lo dejaste."
        />
      ) : (
        <div className="history-list">
          {rows.map(({ entry, manga, chapter }) => {
            const percent = Math.round(((entry.page + 1) / Math.max(1, entry.total)) * 100)
            return (
              <button
                key={entry.id}
                className="history-row"
                onClick={() => onOpenEntry(manga, entry)}
              >
                <div className="history-cover">
                  {manga.coverUrl ? (
                    <img src={manga.coverUrl} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <div className="cover-placeholder">
                      <BookOpen size={16} strokeWidth={1.4} />
                    </div>
                  )}
                </div>
                <div className="history-info">
                  <div className="history-title">{manga.title}</div>
                  <div className="history-meta">
                    {chapter.title} · Página {entry.page + 1} de {entry.total}
                  </div>
                  <div className="history-progress" aria-hidden="true">
                    <span style={{ width: `${percent}%` }} />
                  </div>
                </div>
                <div className="history-side">
                  <span className="history-time">{formatRelativeTime(entry.at)}</span>
                  <ChevronRight size={15} className="history-arrow" />
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
