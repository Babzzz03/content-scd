import { useEffect, useState } from "react"

// What a flyer needs to know about a photo before it can place it well.

export interface PhotoInfo {
  /** The background was removed, so the subject stands on the flyer's own artwork */
  isCutout: boolean
  /** Where a cutout sits in its space. Most stand on the ground, but a wide flat one would sink out of sight. */
  stance: string
  /** A soft blurred copy, for glass panels. CSS blur does not survive the PNG export. */
  frost: string | null
}

const STANDING = "50% 100%"
const PLAIN: PhotoInfo = { isCutout: false, stance: STANDING, frost: null }
const CACHE_SIZE = 30
const cache = new Map<string, Promise<PhotoInfo>>()

export const loadPhoto = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image()
  // Without this a photo from our storage could be shown but not read
  if (!/^(data|blob):/.test(src)) img.crossOrigin = "anonymous"
  img.onload = () => resolve(img)
  img.onerror = () => reject(new Error("That photo could not be opened"))
  img.src = src
})

export const drawTo = (source: CanvasImageSource, w: number, h: number) => {
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(w))
  canvas.height = Math.max(1, Math.round(h))
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** How much of the picture is see-through, and how much is solid. From 0 to 1. */
export const readAlpha = (canvas: HTMLCanvasElement) => {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height)
  let clear = 0
  let solid = 0
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 20) clear++
    else if (data[i] > 200) solid++
  }
  return { clear: clear / (data.length / 4), solid: solid / (data.length / 4) }
}

const inspect = async (src: string): Promise<PhotoInfo> => {
  const img = await loadPhoto(src)
  const ratio = img.naturalHeight / img.naturalWidth || 1
  // Shrinking in steps averages every pixel. In one jump, most would be skipped.
  const small = drawTo(drawTo(img, 200, 200 * ratio), 64, 64 * ratio)
  if (readAlpha(small).clear > 0.1) return { isCutout: true, stance: ratio < 0.52 ? "50% 58%" : STANDING, frost: null }
  const tiny = drawTo(small, 13, 13 * ratio)
  const frost = drawTo(drawTo(drawTo(tiny, 40, 40 * ratio), 120, 120 * ratio), 320, 320 * ratio)
  return { isCutout: false, stance: STANDING, frost: frost.toDataURL("image/jpeg", 0.85) }
}

/** Never fails: a photo that cannot be read is simply treated as an ordinary one. */
export const readPhoto = (src: string): Promise<PhotoInfo> => {
  const known = cache.get(src)
  if (known) return known
  const reading = inspect(src).catch(() => PLAIN)
  if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!)
  cache.set(src, reading)
  return reading
}

export function usePhotoInfo(src?: string | null): PhotoInfo {
  const [read, setRead] = useState<{ src: string; info: PhotoInfo } | null>(null)
  useEffect(() => {
    if (!src) return
    let cancelled = false
    readPhoto(src).then((info) => { if (!cancelled) setRead({ src, info }) })
    return () => { cancelled = true }
  }, [src])
  return read && read.src === src ? read.info : PLAIN
}
