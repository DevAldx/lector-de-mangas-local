import type { ReactElement } from 'react'
import { Clock, Folder, Heart, Library, Plus, Settings, Trash2 } from 'lucide-react'
import type { Collection } from '../../../shared/types'
import type { LibrarySelection } from '../types'

interface SidebarProps {
  selection: LibrarySelection
  showHistory: boolean
  collections: Collection[]
  mangaCount: number
  favoriteCount: number
  historyCount: number
  onSelect: (selection: LibrarySelection) => void
  onOpenHistory: () => void
  onNewCollection: () => void
  onDeleteCollection: (collection: Collection) => void
  onOpenSettings: () => void
  appVersion?: string | null
  updateAvailable?: boolean
}

export function Sidebar({
  selection,
  showHistory,
  collections,
  mangaCount,
  favoriteCount,
  historyCount,
  onSelect,
  onOpenHistory,
  onNewCollection,
  onDeleteCollection,
  onOpenSettings,
  appVersion,
  updateAvailable
}: SidebarProps): ReactElement {
  return (
    <aside className="sidebar">
      <nav className="sidebar-nav" aria-label="Biblioteca">
        <button
          className={`nav-item ${!showHistory && selection.kind === 'all' ? 'active' : ''}`}
          onClick={() => onSelect({ kind: 'all' })}
          aria-current={!showHistory && selection.kind === 'all' ? 'page' : undefined}
        >
          <Library size={17} />
          <span>Biblioteca</span>
          <span className="nav-count">{mangaCount}</span>
        </button>
        <button
          className={`nav-item ${!showHistory && selection.kind === 'favorites' ? 'active' : ''}`}
          onClick={() => onSelect({ kind: 'favorites' })}
          aria-current={!showHistory && selection.kind === 'favorites' ? 'page' : undefined}
        >
          <Heart size={17} />
          <span>Favoritos</span>
          <span className="nav-count">{favoriteCount}</span>
        </button>
        <button
          className={`nav-item ${showHistory ? 'active' : ''}`}
          onClick={onOpenHistory}
          aria-current={showHistory ? 'page' : undefined}
        >
          <Clock size={17} />
          <span>Historial</span>
          <span className="nav-count">{historyCount}</span>
        </button>
      </nav>

      <div className="sidebar-scroll">
        <div className="sidebar-heading">
          <span>Colecciones</span>
          <button className="heading-add" onClick={onNewCollection} title="Nueva colección" aria-label="Nueva colección">
            <Plus size={14} />
          </button>
        </div>

        {collections.length === 0 ? (
          <p className="sidebar-empty">Crea colecciones para agrupar tus mangas.</p>
        ) : (
          collections.map((collection) => {
            const active = !showHistory && selection.kind === 'collection' && selection.id === collection.id
            return (
              <div key={collection.id} className={`collection-row ${active ? 'active' : ''}`}>
                <button
                  className="collection-select"
                  onClick={() => onSelect({ kind: 'collection', id: collection.id })}
                  aria-current={active ? 'page' : undefined}
                  title={collection.name}
                >
                  <Folder size={15} className="collection-icon" />
                  <span className="collection-name">{collection.name}</span>
                </button>
                <span className="nav-count">{collection.mangaIds.length}</span>
                <button
                  className="collection-delete"
                  onClick={() => onDeleteCollection(collection)}
                  title={`Eliminar «${collection.name}»`}
                  aria-label={`Eliminar colección ${collection.name}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )
          })
        )}
      </div>

      <div className="sidebar-footer">
        <button className="nav-item" onClick={onOpenSettings}>
          <Settings size={17} />
          <span>Ajustes</span>
          {appVersion ? <span className="nav-count sidebar-version">v{appVersion}</span> : null}
          {updateAvailable ? (
            <span className="update-dot" title="Hay una actualización disponible" />
          ) : null}
        </button>
      </div>
    </aside>
  )
}
