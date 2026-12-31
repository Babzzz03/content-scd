import { get, post, patch, del, postForm } from './client'

export interface ApiPost {
  _id: string
  platform: 'x' | 'linkedin' | 'instagram'
  content: string
  hashtags: string[]
  mediaUrls: string[]
  postType: string
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed'
  scheduledAt?: string
  publishedAt?: string
  /** Why a failed post did not go out, in plain words */
  automationError?: string | null
  /** Set once "Post" was pressed, so a failed post may be live after all */
  submittedAt?: string | null
  engagement: { likes: number; comments: number; shares: number; reach: number }
  createdAt: string
}

export interface Outreach {
  comments: {
    _id: string
    text?: string
    postUrl: string
    replyUrl?: string | null
    /** False when it was sent but never seen on the platform */
    isConfirmed: boolean
    createdAt: string
  }[]
  limit: number
  /** Null when no account is connected */
  left: number | null
  /** Set while the platform has limited or locked the account */
  pausedReason: string | null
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

  engage: (params: {
    platform: string
    platformAccountId: string
    topic: string
    replyText: string
    repeatCount: number
    tone?: string
    delayBetween?: number
    targetType?: string
  }) => post<{ data: { repeatCount: number } }>('/posts/engage', params),

  /** Comments PostFlow left under other people's posts */
  outreach: (platform: 'x' | 'instagram') => get<{ data: Outreach }>(`/posts/outreach?platform=${platform}`),
}
