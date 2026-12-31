"use client"

import { useRef, useState } from "react"
import { generateApi } from "@/lib/api/generate"
import { ApiError } from "@/lib/api/client"
import { addHashtags } from "@/lib/hashtags"
import { PLATFORM_CONFIG } from "@/lib/types"
import type { CrossPost, CrossPosts, Platform } from "@/lib/types"

interface WriteOptions {
  targets: Platform[]
  from: Platform
  source: string
  useBrandVoice: boolean
}

/** Versions of the current post written for the other platforms. */
export function useCrossPosts() {
  const [versions, setVersions] = useState<CrossPosts>({})
  const lastRequest = useRef(0)

  const write = async ({ targets, from, source, useBrandVoice }: WriteOptions) => {
    const requestId = ++lastRequest.current
    const setAll = (make: (platform: Platform) => CrossPost) =>
      setVersions((prev) => ({ ...prev, ...Object.fromEntries(targets.map((p) => [p, make(p)])) }))

    // The user may have switched a platform off, or asked again, while the AI was writing
    const settle = (make: (platform: Platform) => CrossPost) =>
      setVersions((prev) => {
        const current = targets.filter((p) => prev[p]?.requestId === requestId)
        return { ...prev, ...Object.fromEntries(current.map((p) => [p, make(p)])) }
      })

    setAll(() => ({ status: "writing", text: "", source, requestId }))
    try {
      const res = await generateApi.adapt({ text: source, from, targets, useBrandVoice })
      settle((p) => {
        const { content, hashtags } = res.data.versions[p]
        return { status: "ready", text: addHashtags(content, hashtags, PLATFORM_CONFIG[p].charLimit), source, requestId }
      })
    } catch (err) {
      const error = err instanceof ApiError ? err.message : "Could not write this version. Please try again."
      settle(() => ({ status: "failed", text: "", source, requestId, error }))
    }
  }

  /** The main post word for word. Taking a new id drops any AI answer still on its way. */
  const copy = (platform: Platform, source: string) => {
    const requestId = ++lastRequest.current
    setVersions((prev) => ({ ...prev, [platform]: { status: "ready", text: source, source, requestId } }))
  }

  const edit = (platform: Platform, text: string) =>
    setVersions((prev) => {
      const current = prev[platform]
      return current ? { ...prev, [platform]: { ...current, text } } : prev
    })

  const remove = (platform: Platform) =>
    setVersions((prev) => {
      const next = { ...prev }
      delete next[platform]
      return next
    })

  return { versions, write, copy, edit, remove, reset: () => setVersions({}) }
}
