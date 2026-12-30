"use client"

import { createContext, useContext, useState, useEffect, useCallback } from "react"
import { platformApi, type PlatformAccount as ApiAccount } from "@/lib/api/platform"
import { getAccessToken } from "@/lib/api/client"
import type { ConnectedAccount, Platform } from "@/lib/types"

/** The server lists the account that posts go out from first. */
const toAccounts = (list: ApiAccount[]): ConnectedAccount[] =>
  PLATFORM_LIST.map((platform) => {
    const own = list.filter((a) => a.platform === platform)
    if (!own.length) return { platform, connected: false }
    return { ...mapApiAccount(own[0]), cookieAccountId: own.find((a) => a.hasCookie)?._id }
  })

function mapApiAccount(a: ApiAccount): ConnectedAccount {
  return {
    platform:        a.platform as Platform,
    connected:       a.isActive,
    username:        a.username,
    displayName:     a.displayName,
    profileImageUrl: a.profileImageUrl ?? undefined,
    connectedAt:     a.createdAt ? new Date(a.createdAt) : undefined,
    accountId:       a._id,
    isDirect:        a.isDirect,
    needsReconnect:  a.needsReconnect,
    cookieAccountId: a.hasCookie ? a._id : undefined,
  }
}

interface AccountsContextValue {
  accounts: ConnectedAccount[]
  isLoading: boolean
  /** Platforms that can be connected by signing in, instead of with a cookie */
  directPlatforms: Platform[]
  getAccount: (platform: Platform) => ConnectedAccount
  saveCookie: (platform: Platform, username: string, cookie: string) => Promise<void>
  disconnect: (platform: Platform) => Promise<void>
  refresh: () => Promise<void>
  /** Ask the platform side what is connected. Returns the updated accounts */
  sync: () => Promise<ConnectedAccount[]>
}

const PLATFORM_LIST: Platform[] = ["x", "linkedin", "instagram"]

const AccountsContext = createContext<AccountsContextValue | null>(null)

export function AccountsProvider({ children }: { children: React.ReactNode }) {
  const [accounts, setAccounts] = useState<ConnectedAccount[]>(
    PLATFORM_LIST.map((p) => ({ platform: p, connected: false }))
  )
  const [isLoading, setIsLoading] = useState(false)
  const [directPlatforms, setDirectPlatforms] = useState<Platform[]>([])

  const refresh = useCallback(async () => {
    if (!getAccessToken()) {
      setAccounts(PLATFORM_LIST.map((platform) => ({ platform, connected: false })))
      return
    }

    setIsLoading(true)
    try {
      const res = await platformApi.list()
      setAccounts(toAccounts(res.data.accounts))
      setDirectPlatforms(res.data.directPlatforms)
    } catch {
      // Not authenticated yet
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!getAccessToken()) return
    refresh()
  }, [refresh])

  const sync = useCallback(async () => {
    const res = await platformApi.sync()
    const latest = toAccounts(res.data.accounts)
    setAccounts(latest)
    setDirectPlatforms(res.data.directPlatforms)
    return latest
  }, [])

  const getAccount = (platform: Platform) =>
    accounts.find((a) => a.platform === platform) ?? { platform, connected: false }

  const saveCookie = async (platform: Platform, username: string, cookie: string) => {
    const existing = accounts.find((a) => a.platform === platform)
    if (existing?.cookieAccountId) {
      await platformApi.updateCookie(existing.cookieAccountId, cookie)
    } else {
      await platformApi.connect({ platform, username, cookie })
    }
    await refresh()
  }

  const disconnect = async (platform: Platform) => {
    const account = accounts.find((a) => a.platform === platform)
    if (!account?.accountId) return
    await platformApi.disconnect(account.accountId)
    await refresh()
  }

  return (
    <AccountsContext.Provider value={{ accounts, isLoading, directPlatforms, getAccount, saveCookie, disconnect, refresh, sync }}>
      {children}
    </AccountsContext.Provider>
  )
}

export function useAccounts() {
  const ctx = useContext(AccountsContext)
  if (!ctx) throw new Error("useAccounts must be used within AccountsProvider")
  return ctx
}
