"use client"

import { useEffect, useState, type FormEvent } from "react"
import { ArrowRight, Link2, Loader2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { MediaThumb } from "@/components/ui/media-thumb"
import { Label } from "@/components/ui/label"
import { PLATFORM_ICONS, PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { AiEdit } from "@/components/x-import/ai-edit"
import { PostWizard, type ImportedPost } from "@/components/post-wizard/post-wizard"
import { importApi, type XPost } from "@/lib/api/import"
import { postReaderState, readXPost, type ExtensionState, type SeenPost } from "@/lib/extension"
import { postLength } from "@/lib/post-length"
import { PLATFORM_CONFIG, type Platform } from "@/lib/types"
import { cn } from "@/lib/utils"

const PLATFORMS: Platform[] = ["x", "instagram", "linkedin"]

// X refuses anything longer from accounts without Premium
const X_MAX_SECONDS = 140

type Media = ImportedPost["media"]

/** What did not come across, so nobody publishes half a post without knowing. */
const gapsIn = (post: XPost, missing: number, platform: Platform) => [
  post.isCut && "X only shares the start of long posts. Copy the rest from X if you need it.",
  post.hasHiddenMedia && "This post has photos or a video, and X only shares the words with us.",
  post.hasVideo && "The video could not be copied. Save it from X and add it below.",
  missing > 0 && `${missing} of its photos or videos could not be loaded.`,
  platform === "x" && post.media.some((m) => m.kind === "video" && m.seconds > X_MAX_SECONDS)
    && "This video is longer than 2:20. X only takes that from accounts with Premium.",
].filter((gap): gap is string => Boolean(gap))

/** X shows pictures only to people who are signed in, so the extension has to fetch them. */
const EXTENSION_HELP: Record<Exclude<ExtensionState, "ready">, string> = {
  outdated: "PostFlow can get them for you, but your PostFlow Connect extension is an older version. Open chrome://extensions, press the reload arrow on PostFlow Connect, then refresh this page.",
  missing: "The PostFlow Connect extension can get them for you. Install it in Chrome on your computer (see Settings), then refresh this page.",
}

const toMedia = (file: File) => ({ file, previewUrl: URL.createObjectURL(file) })

/** One broken video must not lose the rest of the post. */
const loadMedia = async (post: XPost) => {
  const results = await Promise.allSettled(post.media.map(importApi.file))
  const media = results.flatMap((r) => (r.status === "fulfilled" ? [toMedia(r.value)] : []))
  return { media, missing: post.missingMedia + results.length - media.length }
}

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
  /** What it will say. Starts as the words on X, and the user or the AI may change them */
  const [text, setText] = useState("")
  const [isEditing, setIsEditing] = useState(false)
  const [loaded, setLoaded] = useState<{ media: Media; missing: number }>({ media: [], missing: 0 })
  /** Files the user picked because X did not share them */
  const [added, setAdded] = useState<Media>([])
  const [withCredit, setWithCredit] = useState(true)
  const [imported, setImported] = useState<ImportedPost | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [isOpeningX, setIsOpeningX] = useState(false)
  const [extension, setExtension] = useState<ExtensionState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    postReaderState().then(setExtension)
  }, [])

  const run = async (work: () => Promise<void>) => {
    setIsBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setIsBusy(false)
    }
  }

  const handleFetch = (e: FormEvent) => {
    e.preventDefault()
    setPost(null)
    setAdded([])
    run(async () => {
      const found = await load(link)
      // X keeps pictures from us, and shows them in the user's own browser
      if (found.hasHiddenMedia && (await postReaderState()) === "ready") await openOnX(found.url)
    })
  }

  /** `keepText` for a second try at the pictures, which must not undo what was written since */
  const load = async (url: string, seen?: SeenPost, keepText = false) => {
    const { data } = await importApi.fromX(url, seen)
    setLoaded(await loadMedia(data.post))
    setPost(data.post)
    if (!keepText) setText(data.post.text)
    return data.post
  }

  const openOnX = async (url: string, keepText = false) => {
    setIsOpeningX(true)
    try {
      await load(url, await readXPost(url), keepText)
    } finally {
      setIsOpeningX(false)
    }
  }

  const fullText = [text.trim(), withCredit && post && `via @${post.author.handle} on X`].filter(Boolean).join("\n\n")
  const length = postLength(platform, fullText)
  const limit = PLATFORM_CONFIG[platform].charLimit

  const handleContinue = (current: XPost) => setImported({
    text: fullText,
    media: [...loaded.media, ...added],
    from: `@${current.author.handle} on X`,
  })

  if (imported) return <PostWizard platform={platform} open onClose={onClose} imported={imported} />

  // Also after a picture failed to arrive, so there is a way to try again
  const canOpenX = extension === "ready" && Boolean(post?.hasHiddenMedia || loaded.missing)
  const gaps = post ? gapsIn(post, loaded.missing, platform) : []
  const isIncomplete = Boolean(post?.hasHiddenMedia || post?.hasVideo) || loaded.missing > 0
  const media = [...loaded.media, ...added]

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import from X</DialogTitle>
          <DialogDescription>Paste the link of a public X post to bring in its text, photos and videos.</DialogDescription>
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
          <Button type="submit" variant={post ? "outline" : "default"} disabled={isBusy || isEditing || !link.trim()}>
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
              <Textarea
                aria-label="Text of the post"
                placeholder="Write something to go with it"
                className="max-h-48 wrap-anywhere"
                value={text}
                disabled={isBusy || isEditing}
                onChange={(e) => setText(e.target.value)}
              />
              <p className={cn("text-xs text-muted-foreground", length > limit && "text-destructive")}>
                {length.toLocaleString()} of {limit.toLocaleString()} characters for {PLATFORM_LABELS[platform]}
                {length > limit && (platform === "x" ? ", too long without X Premium" : ", too long")}
              </p>
              <AiEdit key={post.url} text={text} platform={platform} disabled={isBusy} onChange={setText} onBusyChange={setIsEditing} />
              {media.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {media.map(({ file, previewUrl }, i) => (
                    <MediaThumb
                      key={previewUrl}
                      url={previewUrl}
                      isVideo={file.type.startsWith("video/")}
                      alt={`${file.type.startsWith("video/") ? "Video" : "Photo"} ${i + 1}`}
                      className="aspect-square w-full rounded-lg border"
                    />
                  ))}
                </div>
              )}
            </article>

            {gaps.length > 0 && (
              <Alert>
                <AlertDescription>
                  {gaps.map((gap) => <p key={gap}>{gap}</p>)}
                  {post.hasHiddenMedia && extension && extension !== "ready" && <p>{EXTENSION_HELP[extension]}</p>}
                </AlertDescription>
              </Alert>
            )}

            {isIncomplete && (
              <div className="flex flex-col gap-3">
                {canOpenX && (
                  <div className="flex flex-col gap-1">
                    <Button disabled={isBusy} onClick={() => run(() => openOnX(post.url, text !== post.text))}>
                      {isOpeningX && <Loader2 data-icon="inline-start" className="animate-spin" />}
                      {isOpeningX ? "Getting the pictures from X" : "Try again to get the pictures"}
                    </Button>
                    <p className="text-xs text-muted-foreground">The post opens for a moment in your browser and closes again.</p>
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  <Label htmlFor="import-files">{canOpenX ? "Or add the files yourself" : "Add the files yourself"}</Label>
                  <Input
                    id="import-files"
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime"
                    onChange={(e) => setAdded(Array.from(e.target.files ?? []).map(toMedia))}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="import-credit">Credit @{post.author.handle}</Label>
                <p className="text-xs text-muted-foreground">Ask before reusing someone else&apos;s photos or videos. Switch this off for your own posts.</p>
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

            <Button disabled={isBusy || isEditing} onClick={() => handleContinue(post)}>
              Edit and schedule
              <ArrowRight data-icon="inline-end" />
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
