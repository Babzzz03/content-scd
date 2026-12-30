"use client"

import { useEffect, useState } from "react"
import { fileToDataUrl } from "@/lib/logo"

/**
 * A remote picture as image data. Flyers are exported by copying their markup,
 * and pictures from another site can be left out of the copy or lock the canvas.
 */
export function useImageData(url?: string): string | null {
  const [loaded, setLoaded] = useState<{ url: string; data: string } | null>(null)

  useEffect(() => {
    if (!url || url.startsWith("data:")) return
    const abort = new AbortController()
    fetch(url, { signal: abort.signal })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then(fileToDataUrl)
      .then((data) => setLoaded({ url, data }))
      // The brand name is printed instead, so a missing logo never blocks a post
      .catch((err) => { if (!abort.signal.aborted) console.warn("[BRAND LOGO] could not be loaded", err) })
    return () => abort.abort()
  }, [url])

  if (url?.startsWith("data:")) return url
  return loaded && loaded.url === url ? loaded.data : null
}
