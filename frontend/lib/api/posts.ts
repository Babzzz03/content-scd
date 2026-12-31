import { get, post, patch, del, postForm } from './client'
import type { HandoverJob } from '@/lib/extension'

export interface ApiPost {
  _id: string
  platform: 'x' | 'linkedin' | 'instagram'
  content: string
  hashtags: string[]
  mediaUrls: string[]
  previewUrls?: string[]
  threadParts?: string[]
  postType: string
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed'
  scheduledAt?: string
  publishedAt?: string
  /** Why a failed post did not go out, in plain words */
  automationError?: string | null
  /** Set once "Post" was pressed, so a failed post may be live after all */
  submittedAt?: string | null
  /** The platform's own scheduler has it, or might have it */
  handover?: 'held' | 'unclear' | null
  engagement: { likes: number; comments: number; shares: number; reach: number }
  createdAt: string
}

export const postsApi = {
  list: (params?: { platform?: string; status?: string; page?: number }) => {
    const query = new URLSearchParams(params as Record<string, string>).toString()
    return get<{ data: { posts: ApiPost[]; total: number; pages: number } }>(`/posts${query ? `?${query}` : ''}`)
  },

  getStats: () =>
    get<{ data: { scheduled: number; drafts: number; published: number; failed: number } }>('/posts/stats'),

  create: (formData: FormData) => postForm<{ data: { post: ApiPost } }>('/posts', formData),

  update: (id: string, body: Partial<ApiPost>) =>
    patch<{ data: { post: ApiPost } }>(`/posts/${id}`, body),

  delete: (id: string) => del(`/posts/${id}`),

  publishNow: (id: string) => post(`/posts/${id}/publish`),

  /** Posts the browser extension can hand over, and posts the user has to look up */
  listHandovers: () => get<{ data: { waiting: ApiPost[]; unclear: ApiPost[] } }>('/posts/handovers'),

  /** Gives out what to schedule. From here on the post counts as unclear */
  startHandover: (id: string, isNow = false) => post<{ data: HandoverJob }>(`/posts/${id}/handover`, { isNow }),

  setHandover: (id: string, answer: { state: 'held' | 'posted' | 'unclear' | 'none'; url?: string | null; problem?: string }) =>
    patch<{ data: { post: ApiPost } }>(`/posts/${id}/handover`, answer),

  engage: (params: {
    platform: string
    platformAccountId: string
    topic: string
    replyText: string
    repeatCount: number
    tone?: string
    delayBetween?: number
    targetType?: string
  }) => post<{ data: { engaged: number } }>('/posts/engage', params),
}
