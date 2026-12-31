"use client"

import { useState } from "react"
import { ExternalLink, Loader2 } from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { usePostsContext } from "@/lib/posts-context"
import type { Platform, ScheduledPost } from "@/lib/types"

/** Where the user finds what the platform itself is holding */
export const SCHEDULED_ON: Record<Platform, string> = {
  x: "https://x.com/compose/post/unsent/scheduled",
  // LinkedIn has no address for the list. It is behind the clock in the post box
  linkedin: "https://www.linkedin.com/feed/?shareActive=true",
  instagram: "https://www.instagram.com/",
}

interface HeldPostDialogProps {
  post: ScheduledPost | null
  action: "delete" | "reschedule" | "edit"
  onClose: () => void
  onRemoved: (post: ScheduledPost) => void
}

/** PostFlow cannot take a post back from the platform, so the user has to do it first. */
export function HeldPostDialog({ post, action, onClose, onRemoved }: HeldPostDialogProps) {
  const { setHandover } = usePostsContext()
  const [busy, setBusy] = useState(false)
  if (!post) return null
  const label = PLATFORM_LABELS[post.platform]

  const handleRemoved = async () => {
    setBusy(true)
    try {
      await setHandover(post.id, "none")
      onClose()
      onRemoved(post)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove it from {label} first</DialogTitle>
          <DialogDescription>
            {label} is holding this post and will send it by itself. To {action} it, open your scheduled posts on {label} and
            delete it there.{post.platform === "linkedin" && " On LinkedIn, press the clock, then View all scheduled posts."}
          </DialogDescription>
        </DialogHeader>
        <p className="line-clamp-3 rounded-lg border bg-muted/30 px-3 py-2 text-sm">{post.content}</p>
        <DialogFooter>
          <Button variant="outline" asChild>
            <a href={SCHEDULED_ON[post.platform]} target="_blank" rel="noreferrer">
              <ExternalLink data-icon="inline-start" />
              Open {label}
            </a>
          </Button>
          <Button onClick={handleRemoved} disabled={busy}>
            {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}
            I deleted it there
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
