import { get, post, del } from './client'

export interface PlatformAccount {
  _id: string
  platform: 'x' | 'linkedin' | 'instagram'
  username: string
  displayName: string
  profileImageUrl: string | null
  isActive: boolean
  isVerified: boolean
  hasCookie: boolean
  isDirect: boolean
  needsReconnect: boolean
  dailyPostCount: number
  lastPostedAt: string | null
  createdAt: string
}

interface AccountList {
  data: { accounts: PlatformAccount[]; directPlatforms: PlatformAccount['platform'][] }
}

export const platformApi = {
  list: () => get<AccountList>('/platforms'),

  /** Where to sign in on the platform, or connected: true when nothing is left to do */
  connectDirect: (platform: PlatformAccount['platform']) =>
    post<{ data: { authUrl: string | null; connected: boolean } }>(`/platforms/connect/${platform}`, {}),

  /** Reads what is really connected, after coming back from the platform */
  sync: () => post<AccountList>('/platforms/sync', {}),

  connect: (body: {
    platform: string
    username: string
    cookie: string
    displayName?: string
    profileImageUrl?: string
  }) => post<{ data: { account: PlatformAccount } }>('/platforms', body),

  /** Lets the browser extension save one cookie for this user. Lasts 2 minutes */
  linkCode: (platform: PlatformAccount['platform']) =>
    post<{ data: { code: string } }>('/platforms/link-code', { platform }),

  /** Forgets the cookie. An account that is also signed in stays connected */
  removeCookie: (id: string) => del(`/platforms/${id}/cookie`),

  verify: (id: string) =>
    post<{ data: { valid: boolean }; message: string }>(`/platforms/${id}/verify`, {}),

  disconnect: (id: string) => del(`/platforms/${id}`),
}
