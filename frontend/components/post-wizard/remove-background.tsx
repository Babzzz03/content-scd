"use client"

import { useState } from "react"
import { Eraser, Loader2, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ApiError } from "@/lib/api/client"
import { photosApi } from "@/lib/api/photos"
import { drawTo, loadPhoto, readAlpha, usePhotoInfo } from "@/lib/flyer-photo"

const MAX_SIDE = 1400

// Which photo each cutout came from, kept outside the button so it can still be
// undone after moving to another step. Data URLs are strings, so they are safe keys.
const originals = new Map<string, string>()

/** Sent small, because a phone photo of 8 MB would take minutes on a slow connection. */
const shrink = async (url: string) => {
  const img = await loadPhoto(url)
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = drawTo(img, img.naturalWidth * scale, img.naturalHeight * scale)
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.9), area: canvas.width * canvas.height }
}

const toFile = async (url: string, name: string) => {
  const blob = await (await fetch(url)).blob()
  return new File([blob], `${name}.${blob.type.split("/")[1] ?? "png"}`, { type: blob.type })
}

/** The service always answers with a picture, even when it found nothing worth keeping. */
const checkCutout = async (url: string, area: number) => {
  const img = await loadPhoto(url)
  const { clear } = readAlpha(drawTo(img, 64, 64))
  if (img.naturalWidth * img.naturalHeight < area * 0.015) return "We could not find a clear subject in this photo. Try one with a person or product in front."
  if (clear < 0.02) return "This photo has no background to remove."
  return null
}

interface RemoveBackgroundProps {
  url: string
  onChange: (file: File, url: string) => void
  /** A small round button for thumbnails */
  compact?: boolean
  className?: string
}

/** Leaves only the subject of a photo, and can put the background back. */
export function RemoveBackground({ url, onChange, compact, className }: RemoveBackgroundProps) {
  const [isWorking, setIsWorking] = useState(false)
  const { isCutout } = usePhotoInfo(url)
  const original = originals.get(url)

  const remove = async () => {
    setIsWorking(true)
    try {
      const { dataUrl, area } = await shrink(url)
      const { data } = await photosApi.removeBackground(dataUrl)
      const problem = await checkCutout(data.dataUrl, area)
      if (problem) {
        toast.error("The background was kept", { description: problem })
        return
      }
      originals.set(data.dataUrl, url)
      onChange(await toFile(data.dataUrl, "cutout"), data.dataUrl)
    } catch (err) {
      toast.error("The background was not removed", { description: err instanceof ApiError ? err.message : "Please try again, or use another photo." })
    } finally {
      setIsWorking(false)
    }
  }

  // Arrived without a background, so there is nothing to do or undo
  if (isCutout && !original) return null

  const restore = async () => original && onChange(await toFile(original, "photo"), original)
  const label = original ? "Put background back" : isWorking ? "Removing background" : "Remove background"
  const Icon = original ? Undo2 : isWorking ? Loader2 : Eraser
  return (
    <Button
      type="button"
      variant={compact ? "secondary" : "outline"}
      size={compact ? "icon" : "sm"}
      className={compact ? `size-6 rounded-full ${className ?? ""}` : className}
      disabled={isWorking}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      onClick={original ? restore : remove}
    >
      <Icon data-icon={compact ? undefined : "inline-start"} className={isWorking ? "animate-spin" : undefined} />
      {!compact && label}
    </Button>
  )
}
