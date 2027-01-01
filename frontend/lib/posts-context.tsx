"use client"

import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react"
import { toast } from "sonner"
import { postsApi, type ApiPost } from "@/lib/api/posts"
import { getAccessToken } from "@/lib/api/client"
import { canExtensionPublish, canExtensionSchedule, scheduleWithExtension } from "@/lib/extension"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import type { ScheduledPost, Platform, PostType, ContentIdea } from "@/lib/types"

interface NewPostPayload {
  platform: Platform
  postType: PostType
  content: string
  caption?: string
  hashtags?: string[]
  threadParts?: string[]
  scheduledAt?: Date
  status?: "draft" | "scheduled"
  mediaFiles?: File[]
  source?: "post" | "content-idea"
  ideaData?: ContentIdea
  platformAccountId?: string
}

type HandoverPost = Pick<ApiPost, "_id" | "platform">

interface PostsContextValue {
  scheduledPosts: ScheduledPost[]
  isLoading: boolean
  addScheduledPost: (payload: NewPostPayload) => Promise<ScheduledPost>
  /** False when it could not be deleted. The user has been told why by then */
  removeScheduledPost: (id: string) => Promise<boolean>
  reschedulePost: (id: string, newDate: Date) => Promise<void>
  updateScheduledPost: (id: string, updates: Partial<ScheduledPost>) => Promise<void>
  duplicatePost: (id: string) => Promise<ScheduledPost | null>
  /**
   * X goes out through the browser extension and says itself how it went, so
   * then this waits until it is done. The others are sent by the server.
   */
  publishNow: (id: string, platform: Platform) => Promise<void>
  /** Posts being put in the platform's own scheduler right now */
  isHandingOver: boolean
  /** Puts them there one by one. The user hears how each one went */
  handOver: (posts: HandoverPost[]) => Promise<void>
  /** The same, for the ones among these that need it, when this browser can */
  handOverNew: (ids: string[]) => Promise<void>
  /** Only after the user has removed the post from the platform, or found that it is not there */
  setHandover: (id: string, state: "held" | "none") => Promise<void>
  refresh: () => Promise<void>
}

/** When it went out, or is meant to. A post without a date gets the day it was made, never today */
const dateOf = (p: ApiPost) =>
  new Date((p.status === "published" && p.publishedAt) || p.scheduledAt || p.createdAt)

function apiPostToScheduled(p: ApiPost): ScheduledPost {
  return {
    id: p._id,
    platform: p.platform as Platform,
    postType: p.postType as PostType,
    content: p.content,
    hashtags: p.hashtags,
    threadParts: p.threadParts,
    mediaUrls: p.mediaUrls,
    previewUrls: p.previewUrls,
    scheduledAt: dateOf(p),
    status: p.status as ScheduledPost["status"],
    handover: p.handover,
    createdAt: new Date(p.createdAt),
  }
}

const PostsContext = createContext<PostsContextValue | null>(null)

export function PostsProvider({ children }: { children: React.ReactNode }) {
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isHandingOver, setIsHandingOver] = useState(false)
  const handovers = useRef<Promise<void>>(Promise.resolve())

  const load = useCallback(async () => {
    if (!getAccessToken()) {
      setScheduledPosts([])
      return
    }

    try {
      const res = await postsApi.list()
      setScheduledPosts(res.data.posts.map(apiPostToScheduled))
    } catch {
      // Not signed in yet, or the server is away: keep what is on screen
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      setIsLoading(true)
      await load()
    } finally {
      setIsLoading(false)
    }
  }, [load])

  useEffect(() => {
    if (!getAccessToken()) return
    refresh()
  }, [refresh])

  // Publishing happens on the server and takes a minute or more. Without asking
  // again, a post would read "publishing" for as long as the page stays open.
  const isPublishing = scheduledPosts.some((p) => p.status === "publishing")
  useEffect(() => {
    if (!isPublishing) return
    const timer = setInterval(load, 15_000)
    return () => clearInterval(timer)
  }, [isPublishing, load])

  // Scheduled posts go out while nobody is looking
  useEffect(() => {
    window.addEventListener("focus", load)
    return () => window.removeEventListener("focus", load)
  }, [load])

  const addScheduledPost = async (payload: NewPostPayload): Promise<ScheduledPost> => {
    const formData = new FormData()
    formData.append("platform", payload.platform)
    formData.append("postType", payload.postType)
    formData.append("content", payload.content)
    if (payload.caption) formData.append("caption", payload.caption)
    if (payload.hashtags?.length) formData.append("hashtags", JSON.stringify(payload.hashtags))
    if (payload.threadParts?.length) formData.append("threadParts", JSON.stringify(payload.threadParts))
    if (payload.scheduledAt) formData.append("scheduledAt", payload.scheduledAt.toISOString())
    if (payload.platformAccountId) formData.append("platformAccountId", payload.platformAccountId)
    formData.append("status", payload.status ?? "scheduled")
    payload.mediaFiles?.forEach((f) => formData.append("media", f))

    const res = await postsApi.create(formData)
    const post = apiPostToScheduled(res.data.post)
    setScheduledPosts((prev) => [...prev, post])
    return post
  }

  const publishNow = async (id: string, platform: Platform) => {
    if (platform === "x") return handOver([{ _id: id, platform }], { isNow: true })
    await postsApi.publishNow(id)
    setScheduledPosts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status: "publishing" as const } : p))
    )
  }

  // ─── The platform's own scheduler ───

  /** A lost report leaves the post "unclear", and the user is asked about it later */
  const reportHandover = async (id: string, answer: Parameters<typeof postsApi.setHandover>[1]) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await postsApi.setHandover(id, answer)
        return
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1500 * attempt))
      }
    }
  }

  /** One tab at a time. A post that comes in between waits for its turn */
  const handOver = (posts: HandoverPost[], options?: { isNow?: boolean }) => {
    const turn = handovers.current.then(() => runHandOver(posts, options))
    handovers.current = turn
    return turn
  }

  const runHandOver = async (posts: HandoverPost[], { isNow = false } = {}) => {
    setIsHandingOver(true)
    // What stops one post, such as being signed out, stops the next one too
    const stopped = new Set<string>()
    for (const { _id, platform } of posts) {
      if (stopped.has(platform)) continue
      const label = PLATFORM_LABELS[platform]
      const id = toast.loading(isNow ? `Posting to ${label}` : `Giving your post to ${label}`, {
        description: "A tab opens and fills itself in. Leave it alone until it closes. A video can take a few minutes.",
        duration: Infinity,
      })
      try {
        if (isNow && !(await canExtensionPublish())) {
          throw new Error(`Posting to ${label} works from Chrome on your computer, with the newest PostFlow extension.`)
        }
        const { data: job } = await postsApi.startHandover(_id, isNow)
        const result = await scheduleWithExtension(platform, label, job)
        await reportHandover(_id, result.state === "failed" ? { state: "none", problem: result.problem } : result)
        if (result.state === "posted") {
          const { url } = result
          toast.success(`Your post is on ${label}`, {
            id, duration: 10_000, description: result.account && `From ${platform === "x" ? "@" : ""}${result.account}`,
            action: url ? { label: "View", onClick: () => window.open(url, "_blank", "noopener") } : undefined,
          })
          continue
        }
        if (result.state === "held") {
          const time = new Date(job.at!).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
          toast.success(`${label} will send this post by itself`, {
            id, duration: 8000,
            description: `${time}${result.account ? `, from ${platform === "x" ? "@" : ""}${result.account}` : ""}. Your computer can be off.`,
          })
          continue
        }
        stopped.add(platform)
        if (result.state === "failed") {
          toast.error(`${label} does not have the post yet`, { id, duration: 20_000, description: `${result.problem} ${isNow ? "Nothing was posted." : "It is still scheduled in PostFlow."}` })
        } else {
          toast.warning(`Please check ${label}`, { id, duration: 20_000, description: "We could not see if the post was accepted. The Schedule page tells you what to do." })
        }
      } catch (err) {
        stopped.add(platform)
        toast.error(isNow ? "Nothing was posted" : "The post was not handed over", { id, duration: 12_000, description: err instanceof Error ? err.message : "Please try again." })
      }
    }
    setIsHandingOver(false)
    await load()
  }

  const handOverNew = async (ids: string[]) => {
    if (!ids.length || !(await canExtensionSchedule())) return
    try {
      const { data } = await postsApi.listHandovers()
      await handOver(data.waiting.filter((p) => ids.includes(p._id)))
    } catch {
      // Nothing is lost: they are scheduled, and the Schedule page offers it again
    }
  }

  const setHandover = async (id: string, state: "held" | "none") => {
    await postsApi.setHandover(id, { state })
    const handover = state === "held" ? state : null
    setScheduledPosts((prev) => prev.map((p) => (p.id === id ? { ...p, handover } : p)))
  }

  // Says so itself when it fails, so no button can claim a post is gone while it
  // is still going out
  const removeScheduledPost = async (id: string) => {
    try {
      await postsApi.delete(id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the post. Please try again.")
      return false
    }
    setScheduledPosts((prev) => prev.filter((p) => p.id !== id))
    return true
  }

  const reschedulePost = async (id: string, newDate: Date) => {
    // Moving a draft on the calendar must not quietly turn it into a live post
    const isDraft = scheduledPosts.find((p) => p.id === id)?.status === "draft"
    const status = isDraft ? "draft" : "scheduled"
    await postsApi.update(id, { scheduledAt: newDate.toISOString(), status })
    setScheduledPosts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, scheduledAt: newDate, status } : p))
    )
  }

  const updateScheduledPost = async (id: string, updates: Partial<ScheduledPost>) => {
    const apiUpdates: Partial<ApiPost> = {}
    if (updates.content !== undefined) apiUpdates.content = updates.content
    if (updates.threadParts !== undefined) apiUpdates.threadParts = updates.threadParts
    if (updates.hashtags !== undefined) apiUpdates.hashtags = updates.hashtags
    if (updates.scheduledAt !== undefined) apiUpdates.scheduledAt = updates.scheduledAt.toISOString()
    if (updates.status !== undefined) apiUpdates.status = updates.status as ApiPost["status"]

    if (Object.keys(apiUpdates).length > 0) await postsApi.update(id, apiUpdates)
    setScheduledPosts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updates } : p))
    )
  }

  const duplicatePost = async (id: string): Promise<ScheduledPost | null> => {
    const original = scheduledPosts.find((p) => p.id === id)
    if (!original) return null

    const formData = new FormData()
    formData.append("platform", original.platform)
    formData.append("postType", original.postType)
    formData.append("content", original.content)
    if (original.hashtags?.length) formData.append("hashtags", JSON.stringify(original.hashtags))
    const newDate = new Date(original.scheduledAt.getTime() + 60 * 60 * 1000)
    formData.append("scheduledAt", newDate.toISOString())
    formData.append("status", "draft")

    const res = await postsApi.create(formData)
    const copy = apiPostToScheduled(res.data.post)
    setScheduledPosts((prev) => [...prev, copy])
    return copy
  }

  return (
    <PostsContext.Provider value={{
      scheduledPosts,
      isLoading,
      addScheduledPost,
      removeScheduledPost,
      reschedulePost,
      updateScheduledPost,
      duplicatePost,
      publishNow,
      isHandingOver,
      handOver,
      handOverNew,
      setHandover,
      refresh,
    }}>
      {children}
    </PostsContext.Provider>
  )
}

export function usePostsContext() {
  const ctx = useContext(PostsContext)
  if (!ctx) throw new Error("usePostsContext must be used within PostsProvider")
  return ctx
}
