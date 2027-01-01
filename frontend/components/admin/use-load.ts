"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/** Loads when the page opens and whenever `load` changes. Keep `load` the same with useCallback. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Only the last question counts, answers can arrive in another order
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++latest.current
    try {
      const fresh = await load()
      if (mine !== latest.current) return
      setData(fresh)
      setError(null)
    } catch (err) {
      if (mine === latest.current) setError(err instanceof Error ? err.message : "Could not load this. Please try again.")
    }
  }, [load])

  useEffect(() => {
    // Started by a timer, so the page is drawn first
    const timer = setTimeout(reload)
    return () => clearTimeout(timer)
  }, [reload])

  return { data, error, reload }
}
