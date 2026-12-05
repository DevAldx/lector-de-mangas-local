import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode
} from 'react'
import type {
  HistoryEntry,
  ImportReport,
  LibraryState,
  MangaStatus,
  Settings
} from '../../../shared/types'
import { clamp } from '../lib/format'
import { errorMessage } from '../lib/errors'
import { useToast } from './ToastProvider'

type Status = 'loading' | 'ready' | 'error'

interface LibraryContextValue {
  state: LibraryState | null
  status: Status
  error: string | null
  reload: () => Promise<void>
  importArchives: () => Promise<ImportReport | null>
  importPdfs: () => Promise<ImportReport | null>
  importFolders: () => Promise<ImportReport | null>
  removeManga: (id: string) => Promise<boolean>
  toggleFavorite: (id: string) => Promise<void>
  setMangaStatus: (id: string, status: MangaStatus) => Promise<void>
  createCollection: (name: string) => Promise<{ ok: boolean; error: string | null }>
  deleteCollection: (id: string) => Promise<boolean>
  setMangaCollections: (mangaId: string, collectionIds: string[]) => Promise<void>
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  queueProgress: (mangaId: string, chapterId: string, page: number) => void
  flushProgress: () => void
}

const LibraryContext = createContext<LibraryContextValue | null>(null)
const api = window.mangaAPI

function applyProgress(
  state: LibraryState,
  mangaId: string,
  chapterId: string,
  rawPage: number,
  at: number
): LibraryState {
  const manga = state.mangas.find((item) => item.id === mangaId)
  if (!manga) return state
  const chapter = manga.chapters.find((item) => item.id === chapterId)
  if (!chapter) return state

  const page = clamp(Math.round(rawPage), 0, Math.max(0, chapter.pageCount - 1))
  const updatedManga = {
    ...manga,
    lastRead: {
      chapterId,
      chapterTitle: chapter.title,
      page,
      pageCount: chapter.pageCount,
      updatedAt: at
    }
  }

  const entry: HistoryEntry = {
    id: `${mangaId}:${chapterId}`,
    mangaId,
    chapterId,
    page,
    total: chapter.pageCount,
    at
  }

  return {
    ...state,
    mangas: state.mangas.map((item) => (item.id === mangaId ? updatedManga : item)),
    history: [entry, ...state.history.filter((item) => item.id !== entry.id)].slice(0, 250)
  }
}

export function LibraryProvider({ children }: { children: ReactNode }): ReactElement {
  const [state, setState] = useState<LibraryState | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState<string | null>(null)
  const stateRef = useRef<LibraryState | null>(null)
  const pendingRef = useRef<{ mangaId: string; chapterId: string; page: number } | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { showToast } = useToast()

  const updateState = useCallback((next: LibraryState | null) => {
    stateRef.current = next
    setState(next)
  }, [])

  const reload = useCallback(async () => {
    try {
      setStatus((current) => (current === 'ready' ? current : 'loading'))
      const next = await api.getState()
      updateState(next)
      setStatus('ready')
      setError(null)
    } catch (loadError) {
      setError(errorMessage(loadError))
      setStatus('error')
    }
  }, [updateState])

  useEffect(() => {
    let active = true
    api
      .getState()
      .then((next) => {
        if (!active) return
        updateState(next)
        setStatus('ready')
      })
      .catch((loadError) => {
        if (!active) return
        setError(errorMessage(loadError))
        setStatus('error')
      })
    return () => {
      active = false
    }
  }, [updateState])

  useEffect(() => {
    const unsubscribeState = api.onLibraryChanged((next) => updateState(next))
    const unsubscribeProgress = api.onProgress((update) => {
      const current = stateRef.current
      if (!current) return
      const existing = current.mangas.find((manga) => manga.id === update.manga.id)
      if (
        existing?.lastRead &&
        update.manga.lastRead &&
        existing.lastRead.updatedAt > update.manga.lastRead.updatedAt
      ) {
        return
      }
      updateState({
        ...current,
        mangas: current.mangas.map((manga) =>
          manga.id === update.manga.id ? update.manga : manga
        ),
        history: [
          update.history,
          ...current.history.filter((entry) => entry.id !== update.history.id)
        ].slice(0, 250)
      })
    })

    return () => {
      unsubscribeState()
      unsubscribeProgress()
    }
  }, [updateState])

  const flushProgress = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    api.saveProgress(pending.mangaId, pending.chapterId, pending.page).catch((saveError) => {
      console.error('No se pudo guardar el progreso:', saveError)
    })
  }, [])

  const queueProgress = useCallback(
    (mangaId: string, chapterId: string, page: number) => {
      const now = Date.now()
      const current = stateRef.current
      if (current) updateState(applyProgress(current, mangaId, chapterId, page, now))

      pendingRef.current = { mangaId, chapterId, page }
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(flushProgress, 350)
    },
    [flushProgress, updateState]
  )

  useEffect(() => {
    const handleUnload = () => flushProgress()
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      if (timerRef.current) clearTimeout(timerRef.current)
      flushProgress()
    }
  }, [flushProgress])

  const importArchives = useCallback(async (): Promise<ImportReport | null> => {
    try {
      const report = await api.importArchives()
      updateState(report.state)
      return report
    } catch (importError) {
      showToast(errorMessage(importError), 'error')
      return null
    }
  }, [showToast, updateState])

  const importPdfs = useCallback(async (): Promise<ImportReport | null> => {
    try {
      const report = await api.importPdfs()
      updateState(report.state)
      return report
    } catch (importError) {
      showToast(errorMessage(importError), 'error')
      return null
    }
  }, [showToast, updateState])

  const importFolders = useCallback(async (): Promise<ImportReport | null> => {
    try {
      const report = await api.importFolders()
      updateState(report.state)
      return report
    } catch (importError) {
      showToast(errorMessage(importError), 'error')
      return null
    }
  }, [showToast, updateState])

  const removeManga = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        updateState(await api.removeManga(id))
        return true
      } catch (removeError) {
        showToast(errorMessage(removeError), 'error')
        return false
      }
    },
    [showToast, updateState]
  )

  const toggleFavorite = useCallback(
    async (id: string): Promise<void> => {
      try {
        updateState(await api.toggleFavorite(id))
      } catch (favoriteError) {
        showToast(errorMessage(favoriteError), 'error')
      }
    },
    [showToast, updateState]
  )

  const setMangaStatus = useCallback(
    async (id: string, status: MangaStatus): Promise<void> => {
      const current = stateRef.current
      const previous = current?.mangas.find((manga) => manga.id === id)?.status
      if (current) {
        updateState({
          ...current,
          mangas: current.mangas.map((manga) => (manga.id === id ? { ...manga, status } : manga))
        })
      }
      try {
        updateState(await api.setMangaStatus(id, status))
      } catch (statusError) {
        const latest = stateRef.current
        if (latest && previous) {
          updateState({
            ...latest,
            mangas: latest.mangas.map((manga) =>
              manga.id === id ? { ...manga, status: previous } : manga
            )
          })
        }
        showToast(errorMessage(statusError), 'error')
      }
    },
    [showToast, updateState]
  )

  const createCollection = useCallback(
    async (name: string): Promise<{ ok: boolean; error: string | null }> => {
      try {
        updateState(await api.createCollection(name))
        return { ok: true, error: null }
      } catch (collectionError) {
        return { ok: false, error: errorMessage(collectionError) }
      }
    },
    [updateState]
  )

  const deleteCollection = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        updateState(await api.deleteCollection(id))
        return true
      } catch (collectionError) {
        showToast(errorMessage(collectionError), 'error')
        return false
      }
    },
    [showToast, updateState]
  )

  const setMangaCollections = useCallback(
    async (mangaId: string, collectionIds: string[]): Promise<void> => {
      try {
        updateState(await api.setMangaCollections(mangaId, collectionIds))
      } catch (collectionError) {
        showToast(errorMessage(collectionError), 'error')
      }
    },
    [showToast, updateState]
  )

  const updateSettings = useCallback(
    async (patch: Partial<Settings>): Promise<void> => {
      const previous = stateRef.current?.settings
      if (stateRef.current) {
        updateState({ ...stateRef.current, settings: { ...stateRef.current.settings, ...patch } })
      }
      try {
        const settings = await api.updateSettings(patch)
        if (stateRef.current) updateState({ ...stateRef.current, settings })
      } catch (settingsError) {
        if (previous && stateRef.current) updateState({ ...stateRef.current, settings: previous })
        showToast(errorMessage(settingsError), 'error')
      }
    },
    [showToast, updateState]
  )

  const value = useMemo<LibraryContextValue>(
    () => ({
      state,
      status,
      error,
      reload,
      importArchives,
      importPdfs,
      importFolders,
      removeManga,
      toggleFavorite,
      setMangaStatus,
      createCollection,
      deleteCollection,
      setMangaCollections,
      updateSettings,
      queueProgress,
      flushProgress
    }),
    [
      state,
      status,
      error,
      reload,
      importArchives,
      importPdfs,
      importFolders,
      removeManga,
      toggleFavorite,
      setMangaStatus,
      createCollection,
      deleteCollection,
      setMangaCollections,
      updateSettings,
      queueProgress,
      flushProgress
    ]
  )

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext)
  if (!context) throw new Error('useLibrary debe usarse dentro de LibraryProvider.')
  return context
}
