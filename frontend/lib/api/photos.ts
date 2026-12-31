import { get, post } from './client'

export interface StockPhoto {
  id: number
  previewUrl: string
  alt: string
  /** Shows about as much of what was asked for as the best one found */
  isGoodMatch: boolean
  photographer: string
  pageUrl: string
}

export const photosApi = {
  search: (query: string, page = 1) =>
    get<{ data: { photos: StockPhoto[]; hasMore: boolean } }>(`/photos/search?q=${encodeURIComponent(query)}&page=${page}`),

  /** The full picture, already copied by our server, ready to use like an upload */
  download: (id: number) => get<{ data: { name: string; dataUrl: string } }>(`/photos/${id}`),

  /** The same picture with only its subject left. Takes 10 to 20 seconds. */
  removeBackground: (dataUrl: string) => post<{ data: { dataUrl: string } }>('/photos/cutout', { dataUrl }),
}
