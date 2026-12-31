import { cn } from "@/lib/utils"

interface MediaThumbProps {
  url: string
  isVideo?: boolean
  alt: string
  className?: string
}

/** A photo or a video, filling the box it is given. A video can be played in place. */
export function MediaThumb({ url, isVideo, alt, className }: MediaThumbProps) {
  if (isVideo) {
    return <video src={url} controls playsInline preload="metadata" aria-label={alt} className={cn("bg-black object-contain", className)} />
  }
  return <img src={url} alt={alt} className={cn("object-cover", className)} />
}
