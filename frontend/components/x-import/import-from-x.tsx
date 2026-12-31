"use client"

import { useState, type FormEvent } from "react"
import { ArrowRight, Link2, Loader2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PLATFORM_ICONS, PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { PostWizard, type ImportedPost } from "@/components/post-wizard/post-wizard"
import { importApi, type XPost } from "@/lib/api/import"
import { ApiError } from "@/lib/api/client"
import type { Platform } from "@/lib/types"

const PLATFORMS: Platform[] = ["x", "instagram", "linkedin"]

/** What did not come across, so nobody publishes half a post without knowing. */
const gapsIn = (post: XPost) => [
  post.isCut && "X only shares the start of long posts. Copy the rest from X if you need it.",
  post.hasHiddenMedia && "X did not share the photos or video this time. Save the photos from X and add them below.",
  post.hasVideo && "This post has a video or GIF, which is not imported.",
  post.missingPhotos > 0 && `${post.missingPhotos} of its photos could not be loaded. Import it again, or add them below.`,
].filter((gap): gap is string => Boolean(gap))

const toImported = async (post: XPost, withCredit: boolean, added: ImportedPost["photos"]): Promise<ImportedPost> => ({
  text: [post.text, withCredit && `via @${post.author.handle} on X`].filter(Boolean).join("\n\n"),
  photos: [
    ...await Promise.all(post.photos.map(async ({ name, dataUrl }) => {
      const blob = await (await fetch(dataUrl)).blob()
      return { file: new File([blob], name, { type: blob.type }), previewUrl: dataUrl }
    })),
    ...added,
  ],
  from: `@${post.author.handle} on X`,
})

interface ImportFromXProps {
  /** Chosen to begin with. The user can change it */
  platform: Platform
  onClose: () => void
}

/** Paste a link, check what came in, then carry on in the normal post editor. */
export function ImportFromX({ platform: initialPlatform, onClose }: ImportFromXProps) {
  const [link, setLink] = useState("")
  const [platform, setPlatform] = useState(initialPlatform)
  const [post, setPost] = useState<XPost | null>(null)
  /** Photos the user picked because X did not share them */
  const [added, setAdded] = useState<ImportedPost["photos"]>([])
  const [withCredit, setWithCredit] = useState(true)
  const [imported, setImported] = useState<ImportedPost | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (work: () => Promise<void>) => {
    setIsBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.")
    } finally {
      setIsBusy(false)
    }
  }

  const handleFetch = (e: FormEvent) => {
    e.preventDefault()
    setPost(null)
    setAdded([])
    run(async () => {
      const { data } = await importApi.fromX(link)
      setPost(data.post)
    })
  }

  if (imported) return <PostWizard platform={platform} open onClose={onClose} imported={imported} />

  const gaps = post ? gapsIn(post) : []
  const pictures = [...(post?.photos.map((p) => p.dataUrl) ?? []), ...added.map((p) => p.previewUrl)]

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import from X</DialogTitle>
          <DialogDescription>Paste the link of a public X post to bring in its text and photos.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleFetch} className="flex gap-2">
          <Input
            autoFocus
            aria-label="Link to the X post"
            placeholder="https://x.com/name/status/..."
            value={link}
            disabled={isBusy}
            onChange={(e) => setLink(e.target.value)}
          />
          <Button type="submit" variant={post ? "outline" : "default"} disabled={isBusy || !link.trim()}>
            {isBusy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Link2 data-icon="inline-start" />}
            Get post
          </Button>
        </form>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {post && (
          <>
            <article className="flex flex-col gap-3 rounded-xl border p-4">
              <p className="text-sm font-medium">
                {post.author.name} <span className="font-normal text-muted-foreground">@{post.author.handle}</span>
              </p>
              {post.text && <p className="max-h-48 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm">{post.text}</p>}
              {pictures.length > 0 && (
                <div className="grid grid-cols-4 gap-2">
                  {pictures.map((url, i) => (
                    <img key={i} src={url} alt={`Photo ${i + 1}`} className="aspect-square w-full rounded-lg border object-cover" />
                  ))}
                </div>
              )}
            </article>

            {gaps.length > 0 && (
              <Alert>
                <AlertDescription>{gaps.map((gap) => <p key={gap}>{gap}</p>)}</AlertDescription>
              </Alert>
            )}

            {(post.hasHiddenMedia || post.missingPhotos > 0) && (
              <Input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                aria-label="Add the photos"
                onChange={(e) => setAdded(Array.from(e.target.files ?? []).map((file) => ({ file, previewUrl: URL.createObjectURL(file) })))}
              />
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="import-credit">Credit @{post.author.handle}</Label>
                <p className="text-xs text-muted-foreground">Ask before reusing someone else&apos;s photos. Switch this off for your own posts.</p>
              </div>
              <Switch id="import-credit" checked={withCredit} onCheckedChange={setWithCredit} />
            </div>

            <div className="flex flex-col gap-2">
              <Label>Start with</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={2}
                aria-label="Platform to start with"
                value={platform}
                onValueChange={(value) => value && setPlatform(value as Platform)}
              >
                {PLATFORMS.map((p) => {
                  const Icon = PLATFORM_ICONS[p]
                  return <ToggleGroupItem key={p} value={p}><Icon className="size-3.5" />{PLATFORM_LABELS[p]}</ToggleGroupItem>
                })}
              </ToggleGroup>
              <p className="text-xs text-muted-foreground">You can add the other platforms in the next step, each with its own wording.</p>
            </div>

            <Button disabled={isBusy} onClick={() => run(async () => setImported(await toImported(post, withCredit, added)))}>
              Edit and schedule
              <ArrowRight data-icon="inline-end" />
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
