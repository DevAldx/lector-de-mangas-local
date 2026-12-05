import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { BookOpen, ChevronDown, Folder, FolderPlus, Heart, Search, SearchX, X } from 'lucide-react'
import { naturalCompare, normalizeForSearch } from '../../../shared/text'
import type { Collection, Manga } from '../../../shared/types'
import { useLibrary } from '../state/LibraryProvider'
import { useToast } from '../state/ToastProvider'
import type { LibrarySelection } from '../types'
import { CollectionPickerModal } from '../components/CollectionPickerModal'
import { EmptyState } from '../components/EmptyState'
import { ImportMenu, type ImportKind } from '../components/ImportMenu'
import { MangaCard } from '../components/MangaCard'

interface LibraryViewProps {
  selection: LibrarySelection
  collections: Collection[]
  onOpenManga: (manga: Manga) => void
  onOpenOptions: (manga: Manga) => void
}

export function LibraryView({
  selection,
  collections,
  onOpenManga,
  onOpenOptions
}: LibraryViewProps): ReactElement {
  const { state, updateSettings, setMangaStatus, importArchives, importPdfs, importFolders } =
    useLibrary()
  const { showToast } = useToast()
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<ImportKind | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  const selectionKey = selection.kind === 'collection' ? `collection:${selection.id}` : selection.kind

  useEffect(() => {
    setSearch('')
    setPickerOpen(false)
  }, [selectionKey])

  const collection = selection.kind === 'collection'
    ? collections.find((item) => item.id === selection.id)
    : undefined

  const baseMangas = useMemo(() => {
    if (!state) return []
    if (selection.kind === 'favorites') return state.mangas.filter((manga) => manga.favorite)
    if (selection.kind === 'collection') {
      const collectionMangaIds = new Set(collection?.mangaIds ?? [])
      return state.mangas.filter((manga) => collectionMangaIds.has(manga.id))
    }
    return state.mangas
  }, [state, selection, collection])

  const visibleMangas = useMemo(() => {
    const term = normalizeForSearch(search)
    const filtered = term
      ? baseMangas.filter((manga) => normalizeForSearch(manga.title).includes(term))
      : baseMangas

    const sortBy = state?.settings.sortBy ?? 'recent'
    return [...filtered].sort((a, b) => {
      if (sortBy === 'title') return naturalCompare(a.title, b.title)
      const recentA = a.lastRead?.updatedAt ?? 0
      const recentB = b.lastRead?.updatedAt ?? 0
      if (recentA !== recentB) return recentB - recentA
      return b.addedAt - a.addedAt
    })
  }, [baseMangas, search, state?.settings.sortBy])

  const title = selection.kind === 'favorites'
    ? 'Favoritos'
    : selection.kind === 'collection'
      ? (collection?.name ?? 'Colección')
      : 'Biblioteca'

  const countLabel = `${visibleMangas.length} ${visibleMangas.length === 1 ? 'manga' : 'mangas'}`

  const notifyImport = (report: Awaited<ReturnType<typeof importArchives>>) => {
    if (!report) return
    if (report.imported > 0) {
      showToast(
        report.imported === 1 ? 'Manga importado.' : `${report.imported} mangas importados.`,
        'success'
      )
    }
    if (report.skipped > 0) {
      showToast(
        report.skipped === 1
          ? 'Un manga ya estaba en la biblioteca.'
          : `${report.skipped} mangas ya estaban en la biblioteca.`,
        'info'
      )
    }
    if (report.errors.length > 0) {
      const extra = report.errors.length > 1 ? ` (+${report.errors.length - 1} más)` : ''
      showToast(`${report.errors[0]}${extra}`, 'error')
    }
  }

  const handleImport = async (kind: ImportKind) => {
    if (busy) return
    setBusy(kind)
    const report =
      kind === 'archives'
        ? await importArchives()
        : kind === 'pdfs'
          ? await importPdfs()
          : await importFolders()
    setBusy(null)
    notifyImport(report)
  }

  const emptyState = (() => {
    if (search.trim() && baseMangas.length > 0) {
      return (
        <EmptyState
          icon={<SearchX size={26} strokeWidth={1.5} />}
          title="Sin resultados"
          description={`No hay mangas que coincidan con «${search.trim()}».`}
          action={
            <button className="button button-secondary" onClick={() => setSearch('')}>
              Limpiar búsqueda
            </button>
          }
        />
      )
    }
    if (selection.kind === 'favorites') {
      return (
        <EmptyState
          icon={<Heart size={26} strokeWidth={1.5} />}
          title="Aún no tienes favoritos"
          description="Marca mangas como favoritos desde el menú de opciones de cada portada para tenerlos siempre a mano."
        />
      )
    }
    if (selection.kind === 'collection') {
      return (
        <EmptyState
          icon={<Folder size={26} strokeWidth={1.5} />}
          title="Esta colección está vacía"
          description="Añade mangas de tu biblioteca para agruparlos en esta colección."
          action={
            <button className="button button-secondary" onClick={() => setPickerOpen(true)}>
              <FolderPlus size={15} />
              Añadir mangas
            </button>
          }
        />
      )
    }
    return (
      <EmptyState
        icon={<BookOpen size={27} strokeWidth={1.4} />}
        title="Tu biblioteca está vacía"
        description="Importa archivos CBZ, ZIP o PDF, o una carpeta con imágenes, para empezar a leer. Todo se guarda en tu equipo."
        action={<ImportMenu busy={busy !== null} onImport={(kind) => void handleImport(kind)} />}
      />
    )
  })()

  return (
    <div className="view">
      <header className="view-header">
        <div className="view-title">
          <h1>{title}</h1>
          <p className="view-subtitle">{countLabel}</p>
        </div>

        <div className="view-actions">
          <div className="search-box">
            <Search size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar en la biblioteca…"
              aria-label="Buscar mangas"
              spellCheck={false}
            />
            {search ? (
              <button className="search-clear" onClick={() => setSearch('')} aria-label="Limpiar búsqueda">
                <X size={13} />
              </button>
            ) : null}
          </div>

          <div className="sort-select">
            <select
              value={state?.settings.sortBy ?? 'recent'}
              onChange={(event) => {
                const value = event.target.value
                if (value === 'recent' || value === 'title') void updateSettings({ sortBy: value })
              }}
              aria-label="Ordenar mangas"
            >
              <option value="recent">Última lectura</option>
              <option value="title">Nombre</option>
            </select>
            <ChevronDown size={14} />
          </div>

          {selection.kind === 'collection' ? (
            <button className="button button-secondary" onClick={() => setPickerOpen(true)}>
              <FolderPlus size={15} />
              Añadir mangas
            </button>
          ) : null}

          <ImportMenu busy={busy !== null} onImport={(kind) => void handleImport(kind)} />
        </div>
      </header>

      {visibleMangas.length > 0 ? (
        <div className="manga-grid">
          {visibleMangas.map((manga) => (
            <MangaCard
              key={manga.id}
              manga={manga}
              onOpen={onOpenManga}
              onOptions={onOpenOptions}
              onStatusChange={(target, status) => void setMangaStatus(target.id, status)}
            />
          ))}
        </div>
      ) : (
        emptyState
      )}

      {pickerOpen && collection ? (
        <CollectionPickerModal
          collection={collection}
          mangas={state?.mangas ?? []}
          onClose={() => setPickerOpen(false)}
        />
      ) : null}
    </div>
  )
}
