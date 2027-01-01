"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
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
import { Label } from "@/components/ui/label"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Textarea } from "@/components/ui/textarea"
import { postLength } from "@/lib/post-length"
import { usePostsContext } from "@/lib/posts-context"
import { PLATFORM_CONFIG, type ScheduledPost } from "@/lib/types"
import { cn } from "@/lib/utils"

const CAN_EDIT: ScheduledPost["status"][] = ["draft", "scheduled", "failed"]

const isVideo = (url: string) => /\/video\/|\.(mp4|mov|webm)(\?|$)/i.test(url)

interface EditPostDialogProps {
  post: ScheduledPost
  onClose: () => void
  onSaved: (post: ScheduledPost) => void
}

/** Changes the post itself. Mount it with a key per post, so it starts from that post's words. */
export function EditPostDialog({ post, onClose, onSaved }: EditPostDialogProps) {
  const { updateScheduledPost } = usePostsContext()
  const isThread = (post.threadParts?.length ?? 0) > 1
  const original = isThread ? post.threadParts! : [post.content]
  const [parts, setParts] = useState(original)
  const [busy, setBusy] = useState(false)

  const canEdit = CAN_EDIT.includes(post.status)
  const limit = PLATFORM_CONFIG[post.platform].charLimit
  const isChanged = parts.some((text, i) => text !== original[i])
  // A week after posting only small previews are left
  const isPreview = !post.mediaUrls?.length
  const pictures = isPreview ? post.previewUrls ?? [] : post.mediaUrls!
  const tags = (post.hashtags ?? []).map((tag) => `#${tag.replace(/^#/, "")}`).join(" ")

  const handleSave = async () => {
    setBusy(true)
    try {
      const texts = parts.map((text) => text.trim())
      await updateScheduledPost(post.id, { content: texts[0], ...(isThread && { threadParts: texts }) })
      toast.success("Post updated")
      onClose()
      onSaved(post)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the post. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{canEdit ? "Edit post" : "Your post"}</DialogTitle>
          <DialogDescription>
            {canEdit
              ? `For ${PLATFORM_LABELS[post.platform]}. The time and the pictures stay the same.`
              : `This post has already gone to ${PLATFORM_LABELS[post.platform]}, so it can no longer be changed here.`}
          </DialogDescription>
        </DialogHeader>

        {pictures.length > 0 && (
          <div className="flex gap-2 overflow-x-auto">
            {pictures.map((url, i) =>
              !isPreview && isVideo(url) ? (
                <video key={url} src={url} className="h-24 shrink-0 rounded-lg border" muted />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={url} src={url} alt={`Picture ${i + 1}`} className="h-24 shrink-0 rounded-lg border object-cover" />
              )
            )}
          </div>
        )}
        {pictures.length > 0 && isPreview && (
          <p className="text-xs text-muted-foreground">Small previews. The full files are deleted 7 days after posting.</p>
        )}

        {parts.map((text, i) => {
          // Tags are added after a single post when it goes out, so they count too
          const length = postLength(post.platform, !isThread && tags ? `${text.trim()}\n\n${tags}` : text.trim())
          return (
            <div key={i} className="flex flex-col gap-1.5">
              <Label htmlFor={`edit-part-${i}`}>{isThread ? `Part ${i + 1}` : "Text"}</Label>
              <Textarea
                id={`edit-part-${i}`}
                value={text}
                disabled={!canEdit || busy}
                onChange={(e) => setParts((prev) => prev.map((old, n) => (n === i ? e.target.value : old)))}
              />
              <p className={cn("text-xs text-muted-foreground", length > limit && "text-destructive")}>
                {length} of {limit} characters
                {!isThread && tags && `, with ${tags}`}
              </p>
            </div>
          )
        })}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>{canEdit ? "Cancel" : "Close"}</Button>
          {canEdit && (
            <Button onClick={handleSave} disabled={busy || !isChanged || parts.some((text) => !text.trim())}>
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Save
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
