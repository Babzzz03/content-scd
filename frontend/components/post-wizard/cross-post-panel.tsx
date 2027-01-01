"use client"

import { CheckCircle2, Copy, RefreshCw, Share2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { PLATFORM_ICONS, PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { postLength } from "@/lib/post-length"
import { PLATFORM_CONFIG } from "@/lib/types"
import type { CrossPosts, Platform } from "@/lib/types"
import { cn } from "@/lib/utils"

interface CrossPostPanelProps {
  /** Every platform except the one the post was written for */
  platforms: Platform[]
  versions: CrossPosts
  /** The main post as it reads now, to spot versions written from an older text */
  source: string
  mediaCount: number
  isConnected: (platform: Platform) => boolean
  /** Platforms this post already went to, after another one failed */
  finished: Platform[]
  disabled?: boolean
  onAdd: (platforms: Platform[]) => void
  /** Use the main post word for word instead of an AI version */
  onCopy: (platform: Platform) => void
  onRemove: (platform: Platform) => void
  onEdit: (platform: Platform, text: string) => void
}

export function CrossPostPanel({
  platforms, versions, source, mediaCount, isConnected, finished, disabled, onAdd, onCopy, onRemove, onEdit,
}: CrossPostPanelProps) {
  const missing = platforms.filter((p) => !versions[p] && !finished.includes(p))

  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4" aria-label="Share on other platforms">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Share2 className="size-4 text-muted-foreground" />
            Also share on
          </p>
          <p className="text-xs text-muted-foreground">
            The AI rewrites this post to suit each platform. You can edit every version.
          </p>
        </div>
        {missing.length > 1 && (
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onAdd(missing)}>
            All platforms
          </Button>
        )}
      </div>

      {platforms.map((platform) => {
        const Icon = PLATFORM_ICONS[platform]
        const label = PLATFORM_LABELS[platform]
        const version = versions[platform]
        const isFinished = finished.includes(platform)
        const limit = PLATFORM_CONFIG[platform].charLimit
        const length = postLength(platform, version?.text ?? "")
        const isOver = length > limit
        const isStale = version?.status === "ready" && version.source !== source
        const id = `share-${platform}`

        return (
          <div key={platform} className="flex flex-col gap-2 border-t pt-3">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={id}>
                <Icon className="size-4" />
                {label}
                {!isConnected(platform) && <Badge variant="outline">Not connected</Badge>}
              </Label>
              {isFinished ? (
                <Badge variant="secondary">
                  <CheckCircle2 data-icon="inline-start" />
                  Done
                </Badge>
              ) : (
                <Switch
                  id={id}
                  checked={!!version}
                  disabled={disabled}
                  onCheckedChange={(on) => (on ? onAdd([platform]) : onRemove(platform))}
                />
              )}
            </div>

            {!isFinished && version?.status === "writing" && (
              <div className="flex flex-col gap-2" role="status" aria-label={`Writing the ${label} version`}>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            )}

            {!isFinished && version?.status === "failed" && (
              <Alert variant="destructive">
                <AlertDescription className="flex items-center justify-between gap-3">
                  {version.error}
                  <span className="flex shrink-0 gap-2">
                    <Button size="sm" variant="outline" onClick={() => onCopy(platform)}>Use same text</Button>
                    <Button size="sm" variant="outline" onClick={() => onAdd([platform])}>Try again</Button>
                  </span>
                </AlertDescription>
              </Alert>
            )}

            {!isFinished && version?.status === "ready" && (
              <>
                <Textarea
                  aria-label={`${label} version`}
                  aria-invalid={isOver}
                  rows={platform === "x" ? 4 : 7}
                  value={version.text}
                  disabled={disabled}
                  onChange={(e) => onEdit(platform, e.target.value)}
                />
                <div className="flex items-center justify-between gap-3">
                  <span className={cn("text-xs", isOver ? "text-destructive" : "text-muted-foreground")}>
                    {length.toLocaleString()} / {limit.toLocaleString()} characters{isOver && ", too long"}
                  </span>
                  <span className="flex shrink-0">
                    {version.text !== source && (
                      <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onCopy(platform)}>
                        <Copy data-icon="inline-start" />
                        Use same text
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onAdd([platform])}>
                      <RefreshCw data-icon="inline-start" />
                      Rewrite
                    </Button>
                  </span>
                </div>
                {isStale && (
                  <p className="text-xs text-muted-foreground">
                    You changed the main post after this was written. Rewrite it if the change matters here.
                  </p>
                )}
                {platform === "instagram" && !mediaCount && (
                  <p className="text-xs text-destructive">
                    Instagram needs a picture or video. Go back and add one.
                  </p>
                )}
                {platform === "linkedin" && mediaCount > 1 && (
                  <p className="text-xs text-muted-foreground">Only the first photo or video will be shared on LinkedIn.</p>
                )}
                {platform === "x" && mediaCount > PLATFORM_CONFIG.x.imageMax && (
                  <p className="text-xs text-muted-foreground">
                    Only the first {PLATFORM_CONFIG.x.imageMax} photos and videos will be shared on X.
                  </p>
                )}
              </>
            )}
          </div>
        )
      })}
    </section>
  )
}
