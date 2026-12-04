import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { MangaAPI } from '../shared/api'

const api: MangaAPI = {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getState: () => ipcRenderer.invoke('library:get-state'),
  importArchives: () => ipcRenderer.invoke('library:import-archives'),
  importPdfs: () => ipcRenderer.invoke('library:import-pdfs'),
  importFolders: () => ipcRenderer.invoke('library:import-folders'),
  importPaths: (paths) => ipcRenderer.invoke('library:import-paths', paths),
  removeManga: (id) => ipcRenderer.invoke('library:remove-manga', id),
  toggleFavorite: (id) => ipcRenderer.invoke('library:toggle-favorite', id),
  createCollection: (name) => ipcRenderer.invoke('library:create-collection', name),
  deleteCollection: (id) => ipcRenderer.invoke('library:delete-collection', id),
  setMangaCollections: (mangaId, collectionIds) =>
    ipcRenderer.invoke('library:set-manga-collections', mangaId, collectionIds),
  saveProgress: (mangaId, chapterId, page) =>
    ipcRenderer.invoke('library:save-progress', mangaId, chapterId, page),
  getChapter: (mangaId, chapterId) => ipcRenderer.invoke('library:get-chapter', mangaId, chapterId),
  updateSettings: (patch) => ipcRenderer.invoke('library:update-settings', patch),
  getWindowState: () => ipcRenderer.invoke('window:get-state'),
  setFullscreen: (value) => ipcRenderer.invoke('window:set-fullscreen', value),
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  onWindowState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: Parameters<typeof callback>[0]) =>
      callback(state)
    ipcRenderer.on('window:state', listener)
    return () => ipcRenderer.removeListener('window:state', listener)
  },
  getUpdateState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.send('updater:install'),
  openReleasesPage: () => ipcRenderer.invoke('updater:open-releases'),
  onUpdateState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: Parameters<typeof callback>[0]) =>
      callback(state)
    ipcRenderer.on('updater:state', listener)
    return () => ipcRenderer.removeListener('updater:state', listener)
  }
}

contextBridge.exposeInMainWorld('mangaAPI', api)
