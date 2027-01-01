"use client"

import { createContext, useContext, useState, useEffect, useCallback } from "react"
import { authApi, type AuthUser } from "@/lib/api/auth"
import { getAccessToken } from "@/lib/api/client"

export type UserPlan = "free" | "starter" | "pro" | "agency"

export interface UserProfile {
  name: string
  email: string
  plan: UserPlan
  avatarUrl: string | null
  joinedAt: Date | null
  usage: { postsThisMonth: number; aiGenerationsThisMonth: number }
  subscriptionStatus: string
  /** Only decides what is shown. The server checks it on every request */
  isSuperAdmin: boolean
}

interface UserContextValue {
  user: UserProfile
  isLoading: boolean
  isAuthenticated: boolean
  /** Rejects when it could not be saved, so nobody is told it was */
  updateUser: (updates: { name?: string; avatarUrl?: string | null }) => Promise<UserProfile>
  signOut: () => Promise<void>
  refreshUser: () => Promise<void>
}

const DEFAULT_USER: UserProfile = {
  name: "",
  email: "",
  plan: "free",
  avatarUrl: null,
  joinedAt: null,
  usage: { postsThisMonth: 0, aiGenerationsThisMonth: 0 },
  subscriptionStatus: "inactive",
  isSuperAdmin: false,
}

function mapApiUser(u: AuthUser): UserProfile {
  return {
    name: u.name,
    email: u.email,
    plan: (u.plan as UserPlan) || "free",
    avatarUrl: u.avatarUrl,
    joinedAt: u.createdAt ? new Date(u.createdAt) : null,
    usage: u.usage,
    subscriptionStatus: u.subscriptionStatus,
    isSuperAdmin: u.role === "superadmin",
  }
}

const UserContext = createContext<UserContextValue | null>(null)

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile>(DEFAULT_USER)
  const [isLoading, setIsLoading] = useState(true)
  const [isAuthenticated, setIsAuthenticated] = useState(false)

  const refreshUser = useCallback(async () => {
    try {
      const apiUser = await authApi.me()
      setUser(mapApiUser(apiUser))
      setIsAuthenticated(true)
    } catch {
      setIsAuthenticated(false)
    }
  }, [])

  useEffect(() => {
    if (getAccessToken()) {
      refreshUser().finally(() => setIsLoading(false))
    } else {
      setIsLoading(false)
    }
  }, [refreshUser])

  const updateUser = async ({ name, avatarUrl }: { name?: string; avatarUrl?: string | null }) => {
    const saved = mapApiUser(await authApi.updateProfile({
      ...(name && { name }),
      ...(avatarUrl !== undefined && { avatarUrl: avatarUrl ?? "" }),
    }))
    setUser(saved)
    return saved
  }

  const signOut = async () => {
    // Signing out must work even when the server cannot be told about it
    await authApi.logout().catch(() => {})
    // A full page load, so nothing of this account stays in memory
    window.location.href = "/login"
  }

  return (
    <UserContext.Provider value={{ user, isLoading, isAuthenticated, updateUser, signOut, refreshUser }}>
      {children}
    </UserContext.Provider>
  )
}

export function useUser() {
  const ctx = useContext(UserContext)
  if (!ctx) throw new Error("useUser must be used within UserProvider")
  return ctx
}

export function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2)
}

export const PLAN_LABELS: Record<UserPlan, string> = {
  free: "Free",
  starter: "Starter",
  pro: "Pro",
  agency: "Agency",
}

export const PLAN_COLORS: Record<UserPlan, string> = {
  free: "bg-muted text-muted-foreground",
  starter: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  pro: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  agency: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
}
