import type { MangaAPI } from '../shared/api'

declare global {
  interface Window {
    mangaAPI: MangaAPI
  }
}

export {}
