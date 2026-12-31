"use client"

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { brandVoiceApi, createEmptyBrandVoice, type BrandVoices } from "@/lib/api/brand-voice"
import { useUser } from "@/lib/user-context"
import type { BrandVoice, BrandVoiceSummary } from "@/lib/types"

interface BrandVoiceContextValue {
  /** The voice in use. Empty when there is none */
  brandVoice: BrandVoice
  hasBrandVoice: boolean
  /** All voices of this user, to switch between */
  voices: BrandVoiceSummary[]
  isLoading: boolean
  /** Why the voices could not be loaded, or empty */
  error: string
  refresh: () => Promise<void>
  /** These reject when the server refuses, so nobody is told it worked */
  switchTo: (id: string) => Promise<void>
  remove: (id: string) => Promise<void>
  /** Use one flyer design for every post of the voice in use, or none with "" */
  pinFlyer: (flyerPin: string) => Promise<void>
}

const NONE: BrandVoices = { active: null, voices: [] }

const hasContent = (voice: BrandVoice) => Boolean(
  voice.brandName || voice.industry || voice.targetAudience || voice.description || voice.keyMessages.length
)

const BrandVoiceContext = createContext<BrandVoiceContextValue | null>(null)

/** One copy for the whole app, so a switch reaches every page at once. */
export function BrandVoiceProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading: isUserLoading } = useUser()
  const [{ active, voices }, setData] = useState<BrandVoices>(NONE)
  const [isLoaded, setIsLoaded] = useState(false)
  const [error, setError] = useState("")

  const refresh = useCallback(async () => {
    setError("")
    try {
      setData(await brandVoiceApi.list())
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong.")
    } finally {
      setIsLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (isAuthenticated) void refresh()
  }, [isAuthenticated, refresh])

  const pinFlyer = async (flyerPin: string) => {
    if (!active) return
    await brandVoiceApi.pinFlyer(active.id, flyerPin)
    setData((prev) => (prev.active?.id === active.id ? { ...prev, active: { ...prev.active, flyerPin } } : prev))
  }

  return (
    <BrandVoiceContext.Provider
      value={{
        brandVoice: active ?? createEmptyBrandVoice(),
        hasBrandVoice: Boolean(active && hasContent(active)),
        voices,
        isLoading: isUserLoading || (isAuthenticated && !isLoaded),
        error,
        refresh,
        switchTo: async (id) => setData(await brandVoiceApi.switchTo(id)),
        remove: async (id) => setData(await brandVoiceApi.remove(id)),
        pinFlyer,
      }}
    >
      {children}
    </BrandVoiceContext.Provider>
  )
}

export function useBrandVoice() {
  const ctx = useContext(BrandVoiceContext)
  if (!ctx) throw new Error("useBrandVoice must be used within BrandVoiceProvider")
  return ctx
}
