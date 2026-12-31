import { getBlob, post } from './client'
import type { SeenPost } from '@/lib/extension'

/** A photo comes already copied by our server. A video is large, so it is fetched on its own. */
export type XMedia =
  | { kind: 'photo'; name: string; dataUrl: string }
  | { kind: 'video'; name: string; url: string; seconds: number }

export interface XPost {
  url: string
  author: { name: string; handle: string }
  text: string
  /** In the order of the post */
  media: XMedia[]
  /** Photos and videos the post has that could not be loaded */
  missingMedia: number
  /** X gave only the words, and this post also has photos or a video */
  hasHiddenMedia: boolean
  /** X only shares the start of its longer posts */
  isCut: boolean
  /** A real video, which nobody can copy from the page */
  hasVideo?: boolean
}

export const importApi = {
  /** With what the extension saw, the photos come along. Without it, X gives us the words only */
  fromX: (url: string, seen?: SeenPost) => post<{ data: { post: XPost } }>('/import/x', { url, seen }),

  file: async (media: XMedia): Promise<File> => {
    const blob = media.kind === 'photo'
      ? await (await fetch(media.dataUrl)).blob()
      : await getBlob(`/import/x/video?url=${encodeURIComponent(media.url)}`)
    return new File([blob], media.name, { type: blob.type })
  },
}
