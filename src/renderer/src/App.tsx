import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import { AlertCircle, BookOpen } from 'lucide-react'
import type { Collection, HistoryEntry, Manga } from '../../shared/types'
import { accentVariables } from './lib/colors'
import { useLibrary } from './state/LibraryProvider'
import { useToast } from './state/ToastProvider'
import { useUpdates } from './state/UpdateProvider'
import type { LibrarySelection, ReaderTarget } from './types'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { ConfirmModal } from './components/ConfirmModal'
import { CreateCollectionModal } from './components/CreateCollectionModal'
import { MangaOptionsModal } from './components/MangaOptionsModal'
import { SettingsModal } from './components/SettingsModal'
import { LibraryView } from './screens/LibraryView'
import { HistoryView } from './screens/HistoryView'
import { Reader } from './screens/Reader'

export default function App(): ReactElement {
  const { state, status, error, reload, removeManga, deleteCollection } = useLibrary()
  const { showToast } = useToast()
  const { info, update } = useUpdates()

  const [selection, setSelection] = useState<LibrarySelection>({ kind: 'all' })
  const [showHistory, setShowHistory] = useState(false)
  const [optionsMangaId, setOptionsMangaId] = useState<string | null>(null)
  const [creatingCollection, setCreatingCollection] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pendingMangaId, setPendingMangaId] = useState<string | null>(null)
  const [pendingCollectionId, setPendingCollectionId] = useState<string | null>(null)
  const [reader, setReader] = useState<ReaderTarget | null>(null)
  const [readerFullscreen, setReaderFullscreen] = useState(false)

  const accent = state?.settings.accent ?? '#8b7cf6'

  useEffect(() => {
    const root = document.documentElement
    const variables = accentVariables(accent)
    for (const [name, value] of Object.entries(variables)) {
      root.style.setProperty(name, value)
    }
  }, [accent])

  const collections = state?.collections ?? []
  const mangas = state?.mangas ?? []

  const optionsManga = useMemo(
    () => (optionsMangaId ? mangas.find((manga) => manga.id === optionsMangaId) ?? null : null),
    [mangas, optionsMangaId]
  )

  const pendingManga = useMemo(
    () => (pendingMangaId ? mangas.find((manga) => manga.id === pendingMangaId) ?? null : null),
    [mangas, pendingMangaId]
  )

  const pendingCollection = useMemo(
    () =>
      pendingCollectionId
        ? collections.find((collection) => collection.id === pendingCollectionId) ?? null
        : null,
    [collections, pendingCollectionId]
  )

  const readerManga = useMemo(
    () => (reader ? mangas.find((manga) => manga.id === reader.mangaId) ?? null : null),
    [mangas, reader]
  )

  useEffect(() => {
    if (reader && !readerManga) setReader(null)
  }, [reader, readerManga])

  const openManga = useCallback(
    (manga: Manga) => {
      const fallback = manga.chapters[0]
      if (!fallback) {
        showToast('Este manga no contiene páginas legibles.', 'error')
        return
      }
      const remembered = manga.lastRead
        ? manga.chapters.find((chapter) => chapter.id === manga.lastRead?.chapterId) ?? fallback
        : fallback
      setReader({
        mangaId: manga.id,
        chapterId: remembered.id,
        page: manga.lastRead?.chapterId === remembered.id ? manga.lastRead.page : 0
      })
    },
    [showToast]
  )

  const openHistoryEntry = useCallback(
    (manga: Manga, entry: HistoryEntry) => {
      setReader({ mangaId: manga.id, chapterId: entry.chapterId, page: entry.page })
    },
    []
  )

  const handleSelect = useCallback((next: LibrarySelection) => {
    setShowHistory(false)
    setSelection(next)
  }, [])

  const handleRemoveManga = useCallback(async () => {
    if (!pendingManga) return
    const removed = await removeManga(pendingManga.id)
    setPendingMangaId(null)
    if (!removed) return
    if (optionsMangaId === pendingManga.id) setOptionsMangaId(null)
    if (reader?.mangaId === pendingManga.id) setReader(null)
    showToast('Manga eliminado de la biblioteca.', 'success')
  }, [optionsMangaId, pendingManga, reader, removeManga, showToast])

  const handleDeleteCollection = useCallback(async () => {
    if (!pendingCollection) return
    const deleted = await deleteCollection(pendingCollection.id)
    setPendingCollectionId(null)
    if (!deleted) return
    setSelection((current) =>
      current.kind === 'collection' && current.id === pendingCollection.id
        ? { kind: 'all' }
        : current
    )
    showToast('Colección eliminada.', 'success')
  }, [deleteCollection, pendingCollection, showToast])

  if (status === 'loading' || !state) {
    if (status === 'error') {
      return (
        <div className="app">
          <TitleBar />
          <div className="screen-error">
            <AlertCircle size={30} strokeWidth={1.5} />
            <h2>No se pudo cargar la biblioteca</h2>
            <p>{error}</p>
            <button className="retry-button" onClick={() => void reload()}>
              Reintentar
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="app">
        <TitleBar />
        <div className="screen-loading">
          <BookOpen size={30} strokeWidth={1.4} className="brand-mark" />
          <span>Cargando biblioteca…</span>
          <span className="spinner" />
        </div>
      </div>
    )
  }

  if (reader && readerManga) {
    return (
      <div className="app">
        {readerFullscreen ? null : <TitleBar />}
        <div className="app-body">
          <Reader
            manga={readerManga}
            target={reader}
            onClose={() => setReader(null)}
            onFullscreenChange={setReaderFullscreen}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      {readerFullscreen ? null : <TitleBar />}
      <div className="app-body">
        <Sidebar
          selection={selection}
          showHistory={showHistory}
          collections={collections}
          mangaCount={mangas.length}
          favoriteCount={mangas.filter((manga) => manga.favorite).length}
          historyCount={state.history.length}
          onSelect={handleSelect}
          onOpenHistory={() => setShowHistory(true)}
          onNewCollection={() => setCreatingCollection(true)}
          onDeleteCollection={(collection: Collection) => setPendingCollectionId(collection.id)}
          onOpenSettings={() => setSettingsOpen(true)}
          appVersion={update?.currentVersion ?? info?.version ?? null}
          updateAvailable={update?.status === 'available' || update?.status === 'downloaded'}
        />

        <main className="main">
          {showHistory ? (
            <HistoryView onOpenEntry={openHistoryEntry} />
          ) : (
            <LibraryView
              selection={selection}
              collections={collections}
              onOpenManga={openManga}
              onOpenOptions={(manga) => setOptionsMangaId(manga.id)}
            />
          )}
        </main>
      </div>

      {optionsManga ? (
        <MangaOptionsModal
          manga={optionsManga}
          collections={collections}
          onClose={() => setOptionsMangaId(null)}
          onRemove={(manga) => {
            setOptionsMangaId(null)
            setPendingMangaId(manga.id)
          }}
        />
      ) : null}

      {creatingCollection ? <CreateCollectionModal onClose={() => setCreatingCollection(false)} /> : null}

      {settingsOpen ? <SettingsModal onClose={() => setSettingsOpen(false)} /> : null}

      {pendingManga ? (
        <ConfirmModal
          title="Quitar de la biblioteca"
          message={`Se quitará «${pendingManga.title}» de tu biblioteca y se borrará su progreso de lectura. Los archivos originales no se modifican.`}
          confirmLabel="Quitar manga"
          danger
          onClose={() => setPendingMangaId(null)}
          onConfirm={handleRemoveManga}
        />
      ) : null}

      {pendingCollection ? (
        <ConfirmModal
          title="Eliminar colección"
          message={`Se eliminará la colección «${pendingCollection.name}». Los mangas que contiene seguirán en tu biblioteca.`}
          confirmLabel="Eliminar colección"
          danger
          onClose={() => setPendingCollectionId(null)}
          onConfirm={handleDeleteCollection}
        />
      ) : null}
    </div>
  )
}
