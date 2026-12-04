export type LibrarySelection =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'collection'; id: string }

export interface ReaderTarget {
  mangaId: string
  chapterId: string
  page: number
}

export interface ReaderRequest {
  mangaId: string
  chapterId: string
  page: number
}
