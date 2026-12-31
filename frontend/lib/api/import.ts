import { getBlob, post } from './client'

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
}

export const importApi = {
  /** useAccount opens the post once with the user's own connected X account. Takes up to a minute */
  fromX: (url: string, useAccount = false) => post<{ data: { post: XPost } }>('/import/x', { url, useAccount }),

  file: async (media: XMedia): Promise<File> => {
    const blob = media.kind === 'photo'
      ? await (await fetch(media.dataUrl)).blob()
      : await getBlob(`/import/x/video?url=${encodeURIComponent(media.url)}`)
    return new File([blob], media.name, { type: blob.type })
  },
}
