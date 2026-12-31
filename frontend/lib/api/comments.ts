import { get, post } from './client'
import type { FoundPost } from '@/lib/extension'
import type { Platform } from '@/lib/types'

export interface PostComment {
  id: string
  text: string
  author: string
  createdAt: string
  postId: string
  postText: string
  postUrl?: string
}

export interface SuggestedAnswers {
  kind: string
  /** False when neither Brand Voice nor the website holds the answer */
  known: boolean
  /** Empty when the comment is best left alone, such as spam */
  answers: string[]
}

type CommentRef = Pick<PostComment, 'postId'> & { commentId: string }

export const commentsApi = {
  waiting: (platform: Platform) => get<{ data: { comments: PostComment[] } }>(`/comments?platform=${platform}`),
  suggest: (ref: CommentRef) => post<{ data: SuggestedAnswers }>('/comments/suggest', ref),

  // ── Under other people's posts, pasted by the user ─────────────────────────
  planSearch: (platform: Platform, topic: string) =>
    post<{ data: { searches: string[]; left: number } }>('/comments/outreach/search', { platform, topic }),
  /** Leaves out old posts, our own, and the ones commented on before */
  choose: (platform: Platform, posts: FoundPost[]) =>
    post<{ data: { posts: FoundPost[] } }>('/comments/outreach/choose', { platform, posts }),
  /** Empty when the post is better left alone */
  write: (platform: Platform, text: string) =>
    post<{ data: { comment: string } }>('/comments/outreach/write', { platform, text }),
  /** Counts it for today, and makes sure this post is never offered again */
  claim: (platform: Platform, url: string, text: string) =>
    post<{ data: { left: number } }>('/comments/outreach/claim', { platform, url, text }),
  release: (platform: Platform, url: string) =>
    post<{ data: { left: number } }>('/comments/outreach/release', { platform, url }),

  answer: (ref: CommentRef & { text: string }) => post('/comments/answer', ref),
}
