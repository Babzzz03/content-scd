import { del, get, patch, post } from './client'
import type { Platform } from '@/lib/types'
import type { UserPlan } from '@/lib/user-context'

// ─── What the server sends ────────────────────────────────────────────────────

export interface AdminOverview {
  customers: { total: number; byPlan: Partial<Record<UserPlan, number>>; newThisMonth: number; suspended: number }
  revenue: { paying: number; monthly: number }
  posts: { published: number; failed: number; scheduled: number }
  leadsThisWeek: number
  keys: { total: number; places: number; taken: number; withProblem: number; waiting: number }
  /** What is not set up yet, each with what stops working without it */
  setup: string[]
}

interface Person { _id: string; name: string; email: string }

export interface AdminCustomer extends Person {
  plan: UserPlan
  subscriptionStatus: string
  subscriptionExpiresAt: string | null
  lastPaymentAt: string | null
  lastLoginAt: string | null
  isActive: boolean
  socialKey: string | null
  createdAt: string
}

export interface AdminAction {
  _id: string
  action: string
  subject: string
  detail: string
  createdAt: string
  admin: { name: string } | null
}

export interface AdminCustomerDetail {
  customer: Omit<AdminCustomer, 'socialKey'> & {
    usage: { postsThisMonth: number; aiGenerationsThisMonth: number; leadsThisMonth: number }
    /** -1 is unlimited */
    limits: { label: string; posts: number; ai: number; leads: number }
    paysByCard: boolean
  }
  accounts: {
    _id: string; platform: Platform; username: string; isDirect: boolean; hasCookie: boolean
    needsReconnect: boolean; health: string; healthReason: string
  }[]
  posts: Partial<Record<'draft' | 'scheduled' | 'publishing' | 'published' | 'failed', number>>
  leads: number
  key: { _id: string; label: string; hint: string; isPinned: boolean } | null
  history: AdminAction[]
}

export interface AdminKey {
  _id: string
  label: string
  /** The last characters. The key itself never leaves the server */
  hint: string
  capacity: number
  taken: number
  isPaused: boolean
  connected: number | null
  problem: string | null
  checkedAt: string | null
  customers: (Person & { plan: UserPlan; isActive: boolean; isPinned: boolean })[]
}

export interface AdminKeys { keys: AdminKey[]; waiting: (Person & { plan: UserPlan })[]; placesEach: number }

export interface AddedKey { hint: string; isAdded: boolean; message: string }

export interface AdminProblems {
  posts: { _id: string; user: Person | null; platform: Platform; automationError: string | null; updatedAt: string }[]
  accounts: {
    _id: string; user: Person | null; platform: Platform; username: string
    needsReconnect: boolean; health: string; healthReason: string; updatedAt: string
  }[]
}

export interface Paged { total: number; page: number; pages: number }

// ─── Calls ────────────────────────────────────────────────────────────────────

interface Answer<T> { data: T; message: string }

const read = async <T>(path: string) => (await get<Answer<T>>(`/admin${path}`)).data
/** Gives back the sentence to show */
const change = async (path: string, body: unknown = {}) => (await post<Answer<unknown>>(`/admin${path}`, body)).message

export interface CustomerFilter { search?: string; plan?: string; status?: string; page?: number }

export const adminApi = {
  overview: () => read<AdminOverview>('/overview'),
  problems: () => read<AdminProblems>('/problems'),
  history: (page: number) => read<Paged & { actions: AdminAction[] }>(`/history?page=${page}`),

  customers: (filter: CustomerFilter) => {
    const params = new URLSearchParams()
    for (const [name, value] of Object.entries(filter)) if (value) params.set(name, String(value))
    return read<Paged & { customers: AdminCustomer[] }>(`/customers?${params}`)
  },
  customer: (id: string) => read<AdminCustomerDetail>(`/customers/${id}`),
  changePlan: (id: string, plan: UserPlan, endsAt: string | null) => change(`/customers/${id}/plan`, { plan, endsAt }),
  cancelSubscription: (id: string) => change(`/customers/${id}/cancel-subscription`),
  resetUsage: (id: string) => change(`/customers/${id}/reset-usage`),
  sendPasswordLink: (id: string) => change(`/customers/${id}/password-link`),
  suspend: (id: string, reason: string) => change(`/customers/${id}/suspend`, { reason }),
  reactivate: (id: string) => change(`/customers/${id}/reactivate`),
  giveKey: (id: string) => change(`/customers/${id}/key`),
  takeKey: async (id: string, isForced: boolean) =>
    (await del<Answer<unknown>>(`/admin/customers/${id}/key`, { body: JSON.stringify({ isForced }) })).message,

  keys: () => read<AdminKeys>('/keys'),
  addKeys: async (text: string, capacity: number) =>
    (await post<Answer<{ results: AddedKey[] }>>('/admin/keys', { text, capacity })).data.results,
  checkKeys: () => change('/keys/check'),
  updateKey: async (id: string, changes: { label?: string; capacity?: number; isPaused?: boolean }) =>
    (await patch<Answer<unknown>>(`/admin/keys/${id}`, changes)).message,
  replaceKey: (id: string, key: string) => change(`/keys/${id}/replace`, { key }),
  removeKey: async (id: string) => (await del<Answer<unknown>>(`/admin/keys/${id}`)).message,
}
