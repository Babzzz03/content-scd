import { del, get, patch, post } from './client'

export interface RulePost {
  _id: string
  text: string
  url?: string
  publishedAt?: string
}

export interface CommentDmRule {
  id: string
  version: string
  isOn: boolean
  keywords: string[]
  message: string
  link: string
  linkTitle: string
  /** Under the comment, after the message went out. One of them is picked each time */
  replies: string[]
  stats: { sent: number; failed: number; clicks: number }
  isForEveryPost: boolean
  /** Null for every post, and for a post that is no longer in PostFlow */
  post: RulePost | null
}

export interface CommentDmInput {
  /** Empty for every post, "keep" for the post it has now */
  postId: string
  keywords: string[]
  message: string
  link: string
  linkTitle: string
  replies: string[]
}

export interface CommentDmRun {
  id: string
  who: string
  comment: string
  outcome: 'pending' | 'sent' | 'failed' | 'skipped' | 'gated'
  hasClicked: boolean
  at: string
}

export interface CommentDms {
  isConnected: boolean
  /** False on the free plan */
  canConnect: boolean
  needsReconnect: boolean
  rules: CommentDmRule[]
  posts: RulePost[]
}

export interface SuggestedDm {
  keywords: string[]
  message: string
  replies: string[]
  linkTitle: string
  /** What the user has to add, because nobody told the AI */
  missing: string
}

export const commentDmsApi = {
  list: async () => (await get<{ data: CommentDms }>('/comment-dms')).data,
  /** The same formId again never makes a second rule */
  create: (input: CommentDmInput & { formId: string }) => post('/comment-dms', input),
  update: (id: string, input: CommentDmInput & { version: string }) => patch(`/comment-dms/${id}`, input),
  setOn: (id: string, isOn: boolean) => post(`/comment-dms/${id}/switch`, { isOn }),
  remove: (id: string) => del(`/comment-dms/${id}`),
  runs: async (id: string) => (await get<{ data: { runs: CommentDmRun[] } }>(`/comment-dms/${id}/runs`)).data.runs,
  suggest: async (input: { offer: string; link: string; postId: string }) =>
    (await post<{ data: SuggestedDm }>('/comment-dms/suggest', input)).data,
}
