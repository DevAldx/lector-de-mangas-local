import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode
} from 'react'
import type {
  LibraryScanReport,
  ServerConfigPatch,
  ServerState
} from '../../../shared/types'
import { errorMessage } from '../lib/errors'
import { useToast } from './ToastProvider'

interface ServerContextValue {
  state: ServerState | null
  loading: boolean
  start: () => Promise<void>
  stop: () => Promise<void>
  update: (patch: ServerConfigPatch) => Promise<void>
  rotateToken: () => Promise<void>
  chooseLibraryRoot: () => Promise<void>
  clearLibraryRoot: () => Promise<void>
  rescan: () => Promise<LibraryScanReport | null>
}

const ServerContext = createContext<ServerContextValue | null>(null)
const api = window.mangaAPI

export function ServerProvider({ children }: { children: ReactNode }): ReactElement {
  const [state, setState] = useState<ServerState | null>(null)
  const [loading, setLoading] = useState(true)
  const { showToast } = useToast()

  useEffect(() => {
    let active = true

    api
      .getServerState()
      .then((next) => {
        if (active) setState(next)
      })
      .catch((error) => {
        if (active) showToast(errorMessage(error), 'error')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    const unsubscribe = api.onServerState((next) => setState(next))
    return () => {
      active = false
      unsubscribe()
    }
  }, [showToast])

  const start = useCallback(async () => {
    try {
      setState(await api.startServer())
    } catch (error) {
      showToast(errorMessage(error), 'error')
    }
  }, [showToast])

  const stop = useCallback(async () => {
    try {
      setState(await api.stopServer())
    } catch (error) {
      showToast(errorMessage(error), 'error')
    }
  }, [showToast])

  const update = useCallback(
    async (patch: ServerConfigPatch) => {
      try {
        setState(await api.updateServerConfig(patch))
      } catch (error) {
        showToast(errorMessage(error), 'error')
      }
    },
    [showToast]
  )

  const rotateToken = useCallback(async () => {
    try {
      setState(await api.rotateServerToken())
      showToast('Token renovado. Los dispositivos anteriores deberán reconectarse.', 'success')
    } catch (error) {
      showToast(errorMessage(error), 'error')
    }
  }, [showToast])

  const chooseLibraryRoot = useCallback(async () => {
    try {
      const next = await api.chooseServerLibraryRoot()
      if (next) setState(next)
    } catch (error) {
      showToast(errorMessage(error), 'error')
    }
  }, [showToast])

  const clearLibraryRoot = useCallback(async () => {
    try {
      setState(await api.clearServerLibraryRoot())
    } catch (error) {
      showToast(errorMessage(error), 'error')
    }
  }, [showToast])

  const rescan = useCallback(async (): Promise<LibraryScanReport | null> => {
    try {
      const report = await api.rescanServerLibrary()
      if (report.errors.length > 0) {
        showToast(report.errors[0], 'error')
      } else if (report.imported > 0 || report.updated > 0) {
        const parts: string[] = []
        if (report.imported > 0) parts.push(`${report.imported} manga(s) nuevo(s)`)
        if (report.updated > 0) parts.push(`${report.updated} manga(s) actualizado(s)`)
        showToast(`${parts.join(' y ')}.`, 'success')
      } else {
        showToast('No se encontraron mangas nuevos ni cambios.', 'info')
      }
      return report
    } catch (error) {
      showToast(errorMessage(error), 'error')
      return null
    }
  }, [showToast])

  const value = useMemo<ServerContextValue>(
    () => ({
      state,
      loading,
      start,
      stop,
      update,
      rotateToken,
      chooseLibraryRoot,
      clearLibraryRoot,
      rescan
    }),
    [
      state,
      loading,
      start,
      stop,
      update,
      rotateToken,
      chooseLibraryRoot,
      clearLibraryRoot,
      rescan
    ]
  )

  return <ServerContext.Provider value={value}>{children}</ServerContext.Provider>
}

export function useServer(): ServerContextValue {
  const context = useContext(ServerContext)
  if (!context) throw new Error('useServer debe usarse dentro de ServerProvider.')
  return context
}
