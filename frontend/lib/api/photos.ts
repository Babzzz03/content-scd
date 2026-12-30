import { get } from './client'

export interface StockPhoto {
  id: number
  previewUrl: string
  alt: string
  photographer: string
  pageUrl: string
}

export const photosApi = {
  search: (query: string, page = 1) =>
    get<{ data: { photos: StockPhoto[]; hasMore: boolean } }>(`/photos/search?q=${encodeURIComponent(query)}&page=${page}`),

  /** The full picture, already copied by our server, ready to use like an upload */
  download: (id: number) => get<{ data: { name: string; dataUrl: string } }>(`/photos/${id}`),
}
