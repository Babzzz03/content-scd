import { post } from './client'

export interface XPost {
  url: string
  author: { name: string; handle: string }
  text: string
  /** Already copied by our server, ready to use like an upload */
  photos: { name: string; dataUrl: string }[]
  /** Photos the post has that could not be loaded */
  missingPhotos: number
  hasVideo: boolean
  /** X gave only the words, and this post also has photos or a video */
  hasHiddenMedia: boolean
  /** X only shares the start of its longer posts */
  isCut: boolean
}

export const importApi = {
  fromX: (url: string) => post<{ data: { post: XPost } }>('/import/x', { url }),
}
