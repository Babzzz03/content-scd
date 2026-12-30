import { get, post } from './client'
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
  answer: (ref: CommentRef & { text: string }) => post('/comments/answer', ref),
}
