import { get, post } from './client'

export interface Plan {
  id: string
  label: string
  priceMonthly: number
  features: {
    postsPerMonth: string | number
    aiGenerations: string | number
    platforms: number
    scheduling: boolean
    automation: boolean
    brandVoice: boolean
  }
  paystackPlanCode: string | null
}

export interface CurrentSubscription {
  plan: string
  subscriptionStatus: string
  subscriptionExpiresAt: string | null
}

export const subscriptionApi = {
  getPlans: () => get<{ data: { plans: Plan[] } }>('/subscription/plans'),

  getCurrentSubscription: () => get<{ data: CurrentSubscription }>('/subscription/current'),

  /** Stops the next payment. The plan stays until the paid month is over */
  cancel: () => post<{ data: CurrentSubscription }>('/subscription/cancel'),

  initializeCheckout: (planId: string) =>
    post<{ data: { authorizationUrl: string; reference: string } }>('/subscription/checkout', { planId }),

  verifyPayment: (reference: string) =>
    get<{ data: { plan: string; subscriptionExpiresAt: string | null } }>(
      `/subscription/verify/${encodeURIComponent(reference)}`
    ),
}
