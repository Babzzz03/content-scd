import { get, post, patch, del, getAccessToken } from "./client"
import type { Lead, LeadCampaign, LeadStats, LeadStatus } from "@/lib/types"

export type RobotTask = "find" | "send" | "replies"

export interface RobotStatus {
  /** The latest sitting of this campaign */
  run: {
    id: string
    kind: RobotTask
    checked: number
    found: number
    sent: number
    isRunning: boolean
    isProblem: boolean
    message: string
    createdAt: string
  } | null
  account: { username: string; needsConfirming: boolean } | null
  /** Messages the Instagram account may send today, over all campaigns */
  today: { cap: number; sent: number; left: number }
  /** Approved messages that may go out now */
  ready: number
  /** Approved, but without a comment yet or commented on today */
  notYet: number
}

/** Somebody to leave a comment for, the day before the message */
export interface CommentPerson {
  _id: string
  username: string
  fullName: string
  profileUrl: string
  /** Null for leads found before we kept it. Then only the words are known */
  postUrl: string | null
  postText: string
  comment: string
  isWritten: boolean
  isApproved: boolean
}
export interface WaitingPerson extends CommentPerson { readyAt: string }
export interface FirstComments { isOn: boolean; left: number; people: CommentPerson[]; waiting: WaitingPerson[] }

/** Backend wraps every payload as { success, message, data }. */
interface Envelope<T> {
  success: boolean
  message: string
  data: T
}

export interface ListLeadsParams {
  campaign?: string
  status?: LeadStatus[] | string
  minScore?: number
  hasWebsite?: boolean
  search?: string
  sort?: "score" | "followers" | "recent" | "name"
  page?: number
  limit?: number
}

const buildQuery = (params: Record<string, unknown>) => {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue
    qs.set(key, Array.isArray(value) ? value.join(",") : String(value))
  }
  const str = qs.toString()
  return str ? `?${str}` : ""
}

export const leadsApi = {
  // ── Campaigns ──────────────────────────────────────────────────────────────
  listCampaigns: async (source?: "instagram" | "google_maps") => {
    const res = await get<Envelope<{ campaigns: LeadCampaign[] }>>(
      `/leads/campaigns${source ? `?source=${source}` : ""}`
    )
    return res.data.campaigns
  },

  getCampaign: async (id: string) => {
    const res = await get<Envelope<{ campaign: LeadCampaign }>>(`/leads/campaigns/${id}`)
    return res.data.campaign
  },

  createCampaign: async (body: Partial<LeadCampaign>) => {
    const res = await post<Envelope<{ campaign: LeadCampaign }>>("/leads/campaigns", body)
    return res.data.campaign
  },

  updateCampaign: async (id: string, body: Partial<LeadCampaign>) => {
    const res = await patch<Envelope<{ campaign: LeadCampaign }>>(`/leads/campaigns/${id}`, body)
    return res.data.campaign
  },

  deleteCampaign: (id: string) => del<Envelope<unknown>>(`/leads/campaigns/${id}`),

  startDiscovery: async (id: string) => {
    const res = await post<Envelope<{ campaign: LeadCampaign }>>(`/leads/campaigns/${id}/discover`)
    return res
  },

  // ── The robot in the user's own browser ────────────────────────────────────
  robotStatus: async (campaignId: string) =>
    (await get<Envelope<RobotStatus>>(`/leads/campaigns/${campaignId}/robot`)).data,

  /** The code is for the extension. It only fits this one run */
  startRobot: async (campaignId: string, kind: RobotTask) =>
    (await post<Envelope<{ id: string; code: string }>>(`/leads/campaigns/${campaignId}/robot`, { kind })).data,

  /** `didNotOpen`: the extension could not start it, so nobody pressed Stop */
  stopRobot: (runId: string, didNotOpen = false) => post<Envelope<unknown>>(`/leads/robot/${runId}/stop`, { didNotOpen }),

  /** The user has confirmed on Instagram that it is them */
  confirmedIdentity: (campaignId: string) => post<Envelope<unknown>>(`/leads/campaigns/${campaignId}/robot/confirmed`),

  // ── The comment before the message ─────────────────────────────────────────
  firstComments: async (campaignId: string) =>
    (await get<Envelope<FirstComments>>(`/leads/campaigns/${campaignId}/comments`)).data,
  writeFirstComment: async (id: string) =>
    (await post<Envelope<{ person: CommentPerson }>>(`/leads/${id}/comment/write`)).data.person,
  /** Counts it for today. The message may go out from `readyAt` on */
  firstCommentDone: (id: string, text: string) => post<Envelope<{ readyAt: string }>>(`/leads/${id}/comment/done`, { text }),
  skipFirstComment: (id: string) => post<Envelope<unknown>>(`/leads/${id}/comment/skip`),
  undoFirstComment: (id: string) => post<Envelope<unknown>>(`/leads/${id}/comment/undo`),

  pauseCampaign:  (id: string) => post<Envelope<{ campaign: LeadCampaign }>>(`/leads/campaigns/${id}/pause`),
  resumeCampaign: (id: string) => post<Envelope<{ campaign: LeadCampaign }>>(`/leads/campaigns/${id}/resume`),
  syncReplies:    (id: string) => post<Envelope<unknown>>(`/leads/campaigns/${id}/sync-replies`),

  // ── Leads ──────────────────────────────────────────────────────────────────
  listLeads: async (params: ListLeadsParams = {}) => {
    const res = await get<Envelope<{ leads: Lead[]; total: number; page: number; pages: number }>>(
      `/leads${buildQuery(params as Record<string, unknown>)}`
    )
    return res.data
  },

  getStats: async (campaign?: string) => {
    const res = await get<Envelope<LeadStats>>(`/leads/stats${buildQuery({ campaign })}`)
    return res.data
  },

  updateLead: async (id: string, body: Partial<Pick<Lead, "draftMessage" | "approvedMessage" | "status">>) => {
    const res = await patch<Envelope<{ lead: Lead }>>(`/leads/${id}`, body)
    return res.data.lead
  },

  approve: async (id: string, message?: string) => {
    const res = await post<Envelope<{ lead: Lead }>>(`/leads/${id}/approve`, { message })
    return res.data.lead
  },

  skip: async (id: string, reason?: string) => {
    const res = await post<Envelope<{ lead: Lead }>>(`/leads/${id}/skip`, { reason })
    return res.data.lead
  },

  redraft: async (id: string) => {
    const res = await post<Envelope<{ lead: Lead }>>(`/leads/${id}/draft`)
    return res.data.lead
  },

  /** Send immediately. The daily cap still applies unless force is set. */
  sendNow: async (id: string, opts: { message?: string; force?: boolean } = {}) => {
    const res = await post<Envelope<{ lead: Lead; result: { sent: boolean; reason?: string } }>>(
      `/leads/${id}/send`,
      opts
    )
    return res
  },

  // ── Google Maps call list ──────────────────────────────────────────────────
  generateScript: async (id: string, channel: "call" | "whatsapp" = "call") => {
    const res = await post<Envelope<{ lead: Lead; script: string; hook: string; objection: string }>>(
      `/leads/${id}/script`, { channel }
    )
    return res.data
  },

  recordOutcome: async (
    id: string,
    body: { outcome?: string; method?: "call" | "whatsapp"; notes?: string }
  ) => {
    const res = await post<Envelope<{ lead: Lead }>>(`/leads/${id}/outcome`, body)
    return res.data.lead
  },

  bulk: async (ids: string[], action: "approve" | "skip", reason?: string) => {
    const res = await post<Envelope<{ changed: number; blocked: number }>>("/leads/bulk", { ids, action, reason })
    return res
  },

  /**
   * CSV export. Goes through raw fetch rather than the JSON client because the
   * response is a file, not an envelope.
   */
  exportCsvUrl: (params: { campaign?: string; status?: string } = {}) => {
    const base = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api"
    return `${base}/leads/export${buildQuery(params as Record<string, unknown>)}`
  },

  downloadCsv: async (params: { campaign?: string; status?: string } = {}) => {
    const res = await fetch(leadsApi.exportCsvUrl(params), {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
    })
    if (!res.ok) throw new Error("Export failed")
    return res.blob()
  },
}
