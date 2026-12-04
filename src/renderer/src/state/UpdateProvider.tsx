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
import type { AppInfo, UpdateState } from '../../../shared/types'

interface UpdateContextValue {
  info: AppInfo | null
  update: UpdateState | null
  check: () => Promise<void>
  download: () => Promise<void>
  install: () => void
  openReleases: () => void
}

const UpdateContext = createContext<UpdateContextValue | null>(null)
const api = window.mangaAPI

export function UpdateProvider({ children }: { children: ReactNode }): ReactElement {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [update, setUpdate] = useState<UpdateState | null>(null)

  useEffect(() => {
    let active = true

    api
      .getAppInfo()
      .then((next) => {
        if (active) setInfo(next)
      })
      .catch(() => undefined)

    api
      .getUpdateState()
      .then((next) => {
        if (active) setUpdate(next)
      })
      .catch(() => undefined)

    const unsubscribe = api.onUpdateState((next) => setUpdate(next))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const check = useCallback(async () => {
    try {
      setUpdate(await api.checkForUpdates())
    } catch (error) {
      console.error('No se pudo comprobar la actualización:', error)
    }
  }, [])

  const download = useCallback(async () => {
    try {
      setUpdate(await api.downloadUpdate())
    } catch (error) {
      console.error('No se pudo descargar la actualización:', error)
    }
  }, [])

  const install = useCallback(() => {
    api.installUpdate()
  }, [])

  const openReleases = useCallback(() => {
    void api.openReleasesPage()
  }, [])

  const value = useMemo<UpdateContextValue>(
    () => ({ info, update, check, download, install, openReleases }),
    [info, update, check, download, install, openReleases]
  )

  return <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
}

export function useUpdates(): UpdateContextValue {
  const context = useContext(UpdateContext)
  if (!context) throw new Error('useUpdates debe usarse dentro de UpdateProvider.')
  return context
}
