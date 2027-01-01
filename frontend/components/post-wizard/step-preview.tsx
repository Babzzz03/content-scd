"use client"

import { useContext, useState, type MutableRefObject, type ReactNode } from "react"
import {
  Hash,
  CalendarDays,
  BookmarkIcon,
  Copy,
  ImageIcon,
  Plus,
  Trash2,
  Maximize2,
  X,
  Download,
  Eye,
  EyeOff,
  Upload,
  RefreshCw,
  Shuffle,
  Sparkles,
  Loader2,
  Zap,
} from "lucide-react"
import { PhotoSearch } from "@/components/post-wizard/photo-search"
import { RemoveBackground } from "./remove-background"
import { FlyerCanvas } from "@/components/post-wizard/flyer-canvas"
import type { FlyerCanvasHandle } from "@/components/post-wizard/flyer-canvas"
import { FlyerBrandContext } from "@/components/post-wizard/flyer-layouts"
import { SlideDesignFields } from "@/components/post-wizard/slide-design-fields"
import { PLATFORM_ICONS, PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { postLength } from "@/lib/post-length"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { MediaThumb } from "@/components/ui/media-thumb"
import { cn } from "@/lib/utils"
import type { Platform, PostWizardState, GeneratedPostContent, FlyerContent, FlyerTemplate } from "@/lib/types"
import { PLATFORM_CONFIG } from "@/lib/types"
import { MAX_SLIDES, canImageEveryTweet, imagesEveryTweet, isSlidePost, postedFlyerCount, slidePage } from "@/lib/flyer-slides"
import { addHashtags, hasHashtag, removeHashtag } from "@/lib/hashtags"
import { FLYER_FONTS } from "@/lib/flyer-fonts"
import { defaultHeadlineColor } from "@/lib/flyer-color"

import { shapedFor } from "@/lib/flyer-style"
import { missingPart } from "@/lib/slide-designs"
import { toast } from "sonner"

interface StepPreviewProps {
  state: PostWizardState
  content: GeneratedPostContent
  flyerRefs: MutableRefObject<(FlyerCanvasHandle | null)[]>
  onUpdateCaption: (caption: string) => void
  onUpdateFlyer: (idx: number, updates: Partial<FlyerContent>) => void
  /** Writes one more, and returns where it is. Null when that did not work */
  onAddFlyer: () => Promise<number | null>
  onWriteFlyer: (idx: number) => void
  isWritingSlide: boolean
  /** Pictures still waiting for their photo */
  photosLeft: number
  onAnotherPhoto: (idx: number) => Promise<void>
  onAnotherLook: () => void
  onAddCustomFlyer: (url: string) => void
  onDeleteFlyer: (idx: number) => void
  onUpdateThreadPost: (idx: number, text: string) => void
  onAddThreadPost: () => void
  onDeleteThreadPost: (idx: number) => void
  onRemoveImage: (idx: number) => void
  onSetThreadImages: (mode: "first" | "each") => void
  onSetLogo: (file: File, url: string) => void
  onClearLogo: () => void
  onPublishNow?: () => void
  isPublishing?: boolean
  /** A send is running, so nothing may start a second one */
  isBusy?: boolean
  /** The "Also share on" section */
  crossPost?: ReactNode
  onSchedule: () => void
  onSaveDraft: () => void
  onDuplicate: () => void
  onSelectVariation: (idx: number) => void
}

export function StepPreview({
  state,
  content,
  flyerRefs,
  onUpdateCaption,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onUpdateFlyer,
  onAddFlyer,
  onWriteFlyer,
  isWritingSlide,
  photosLeft,
  onAnotherPhoto,
  onAnotherLook,
  onAddCustomFlyer,
  onDeleteFlyer,
  onUpdateThreadPost,
  onAddThreadPost,
  onDeleteThreadPost,
  onRemoveImage,
  onSetThreadImages,
  onSetLogo,
  onClearLogo,
  onPublishNow,
  isPublishing,
  isBusy,
  crossPost,
  onSchedule,
  onSaveDraft,
  onDuplicate,
  onSelectVariation,
}: StepPreviewProps) {
  const brand = useContext(FlyerBrandContext)
  const [activeFlyerIdx, setActiveFlyerIdx] = useState(0)
  const [showFullView, setShowFullView] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isFindingPhoto, setIsFindingPhoto] = useState(false)

  const PlatformIcon = PLATFORM_ICONS[state.platform]
  const cfg = PLATFORM_CONFIG[state.platform]

  const isVideo = (idx: number) => Boolean(state.imageFiles[idx]?.type.startsWith("video/"))

  // Return the correct background URL for flyer at position `index`.
  // Slide 0 uses the main uploaded background; slides 1..N use the extra
  // per-slide backgrounds from imagePreviewUrls[index-1].
  const getFlyerBg = (flyer: FlyerContent, index: number): string | null => {
    // The user's own picture always goes before one PostFlow found
    if (flyer.imageUrl != null && !flyer.isAutoPhoto) return flyer.imageUrl
    // A video cannot be the background of a drawn slide
    const uploaded = index === 0 ? state.imagePreviewUrl : isVideo(index - 1) ? undefined : state.imagePreviewUrls[index - 1]
    // A designed slide looks finished without a photo, so the cover's is not repeated
    return uploaded ?? flyer.imageUrl ?? (flyer.design ? null : state.imagePreviewUrl)
  }

  const canvasProps = (f: FlyerContent, i: number) => ({
    imageUrl: getFlyerBg(f, i),
    text: f.text,
    subtext: f.subtext,
    fontFamily: f.fontFamily,
    headlineColor: f.headlineColor,
    accentColor: f.accentColor,
    categoryLabel: f.categoryLabel,
    logoUrl: state.logoPreviewUrl,
    hideTag: f.hideTag,
    hideHeadline: f.hideHeadline,
    hideSubtext: f.hideSubtext,
    hideLogo: f.hideLogo,
    design: f.design,
    page: slidePage(state, i),
  })

  // Override template aspect ratio to match the target platform + post type so
  // the exported PNG has the correct dimensions for that platform.
  const effectiveTemplate = state.selectedFlyer && shapedFor(state.selectedFlyer, state.platform, state.postType)

  // Clamp active index
  const isSlides    = isSlidePost(state)
  const isThread    = state.postType === "thread"
  const everyTweet  = imagesEveryTweet(state)
  const postedCount = postedFlyerCount(state)
  // A thread's other flyers only matter when every tweet carries one
  const shownFlyers = isThread ? content.flyers.slice(0, postedCount) : content.flyers
  const flyerName   = (i: number) => (isSlides ? `Slide ${i + 1}` : isThread ? `Tweet ${i + 1}` : `Flyer ${i + 1}`)
  const safeIdx     = Math.min(activeFlyerIdx, Math.max(0, shownFlyers.length - 1))
  const activeFlyer = content.flyers[safeIdx]

  const accentSwatch = activeFlyer?.accentColor ?? (brand.color || state.selectedFlyer?.accentColor || "#22c55e")
  const headlineSwatch = activeFlyer?.headlineColor ?? (state.selectedFlyer
    ? defaultHeadlineColor(state.selectedFlyer.layout, accentSwatch)
    : "#ffffff")

  const handleAnotherPhoto = async () => {
    setIsFindingPhoto(true)
    await onAnotherPhoto(safeIdx)
    setIsFindingPhoto(false)
  }

  const handleCopyCaption = () => {
    navigator.clipboard.writeText(content.caption)
    toast.success("Caption copied to clipboard")
  }

  const handleDownload = async () => {
    setIsDownloading(true)
    try {
      // Custom-image flyers: direct link download
      if (activeFlyer?.customImageUrl) {
        const link = document.createElement("a")
        link.download = `custom-flyer-${safeIdx + 1}.png`
        link.href = activeFlyer.customImageUrl
        link.click()
        toast.success("Flyer downloaded")
        return
      }
      const handle = flyerRefs.current[safeIdx]
      if (!handle) return
      const safeName = (activeFlyer?.text ?? "flyer").slice(0, 20).replace(/\s+/g, "-").toLowerCase()
      await handle.downloadImage(`${safeName}-flyer-${safeIdx + 1}.png`)
      toast.success("Flyer downloaded")
    } catch (err) {
      console.error("[DOWNLOAD]", err)
      toast.error("Download failed", { description: "Please try again" })
    } finally {
      setIsDownloading(false)
    }
  }

  // Hashtags go in the text that gets published: the caption, or a thread's last post
  const lastThreadIdx = (content.threadPosts?.length ?? 0) - 1
  const hashtagText = isThread ? content.threadPosts![lastThreadIdx] : content.caption
  const toggleHashtag = (tag: string) => {
    const next = hasHashtag(hashtagText, tag)
      ? removeHashtag(hashtagText, tag)
      : addHashtags(hashtagText, [tag], state.platform)
    if (next === hashtagText) {
      toast.error("No room for that hashtag", { description: "Shorten your text first" })
      return
    }
    if (isThread) onUpdateThreadPost(lastThreadIdx, next)
    else onUpdateCaption(next)
  }

  const captionLength = postLength(state.platform, content.caption)
  const isOverLimit   = captionLength > cfg.charLimit

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-base font-semibold">Preview your post</h3>
        <p className="text-sm text-muted-foreground mt-1">
          You can change everything. The preview follows along.
        </p>
      </div>

      {/* Platform + post type badges */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 rounded-full border bg-muted px-3 py-1">
          <PlatformIcon className="size-3.5" />
          <span className="text-xs font-medium">{PLATFORM_LABELS[state.platform]}</span>
        </div>
        <Badge variant="outline" className="text-xs capitalize">{state.postType}</Badge>
        {state.aiInput.useBrandVoice && (
          <Badge variant="secondary" className="text-xs">Brand Voice On</Badge>
        )}
        <span className="text-[10px] text-muted-foreground ml-auto">{cfg.captionHint}</span>
      </div>

      {/* ── Custom flyer preview ───────────────────────────────────────────────── */}
      {state.customFlyerPreviewUrl && (
        <div className="relative rounded-xl overflow-hidden border-2 border-primary/40">
          <img
            src={state.customFlyerPreviewUrl}
            alt="Your flyer"
            className="w-full max-h-64 object-contain bg-muted/20"
          />
          <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-black/50 to-transparent px-3 py-2">
            <p className="text-[11px] text-white font-medium flex items-center gap-1.5">
              <ImageIcon className="size-3" />
              Your custom flyer
            </p>
          </div>
        </div>
      )}

      {/* ── Template flyer section ─────────────────────────────────────────────── */}
      {state.selectedFlyer && !state.customFlyerPreviewUrl && content.flyers.length > 0 && (
        <div className="space-y-3">
          {/* Flyer tabs + add button */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              {isSlides ? "Slides" : isThread ? "Pictures" : "Flyers"}
            </span>
            {isThread && canImageEveryTweet(state) && (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={2}
                aria-label="Which tweets get a picture"
                value={everyTweet ? "each" : "first"}
                onValueChange={(mode) => mode && onSetThreadImages(mode as "first" | "each")}
              >
                <ToggleGroupItem value="first">First tweet only</ToggleGroupItem>
                <ToggleGroupItem value="each">Every tweet</ToggleGroupItem>
              </ToggleGroup>
            )}
            {shownFlyers.length > 1 && isThread && <span className="basis-full" />}
            {(!isThread || everyTweet) && shownFlyers.map((f, i) => (
              <button
                key={f.id}
                onClick={() => setActiveFlyerIdx(i)}
                className={cn(
                  "px-3 py-1 rounded-full text-xs font-medium border transition-colors",
                  safeIdx === i
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border hover:border-primary/50 text-muted-foreground hover:text-foreground"
                )}
              >
                {flyerName(i)}
              </button>
            ))}
            {!isThread && !(state.platform === "linkedin" && state.postType === "carousel") && content.flyers.length < MAX_SLIDES && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 text-[11px] px-2.5 gap-1"
                  disabled={isWritingSlide}
                  onClick={async () => {
                    const at = await onAddFlyer()
                    if (at !== null) setActiveFlyerIdx(at)
                  }}
                >
                  {isWritingSlide ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
                  {isWritingSlide ? "Writing" : "Add"}
                </Button>
                <label
                  htmlFor="upload-custom-flyer-preview"
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
                >
                  <Upload className="size-3" />Upload
                  <input
                    id="upload-custom-flyer-preview"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      const url = URL.createObjectURL(file)
                      onAddCustomFlyer(url)
                      setActiveFlyerIdx(content.flyers.length)
                      e.target.value = ""
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {shownFlyers.length > postedCount && (
            <p className="text-xs text-muted-foreground">Only {flyerName(0)} is posted. Download the others to use elsewhere.</p>
          )}

          {/* Canvas preview + controls */}
          {activeFlyer && (
            <>
              <div className="relative">
                <div className="mx-auto w-full max-w-[280px] rounded-xl overflow-hidden border border-border/50 shadow-md">
                  {activeFlyer.customImageUrl ? (
                    /* Plain uploaded image — renders as-is */
                    <img
                      src={activeFlyer.customImageUrl}
                      alt={`Flyer ${safeIdx + 1}`}
                      className="w-full block"
                    />
                  ) : (
                    <FlyerCanvas
                      template={effectiveTemplate!}
                      {...canvasProps(activeFlyer, safeIdx)}
                    />
                  )}
                </div>
              </div>

              {/* Under the picture, where they hide nothing of it */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" variant="outline" onClick={onAnotherLook}>
                  <Shuffle data-icon="inline-start" />
                  Another look
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowFullView(true)}>
                  <Maximize2 data-icon="inline-start" />
                  Full view
                </Button>
              </div>

              {photosLeft > 0 ? (
                <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                  <Loader2 className="size-3.5 animate-spin" /> Finding photos that fit
                </p>
              ) : activeFlyer.isAutoPhoto && getFlyerBg(activeFlyer, safeIdx) === activeFlyer.imageUrl && (
                <p className="text-center text-xs text-muted-foreground">
                  A free photo from Pixabay. It shows the idea, so use your own when it is about your product.
                </p>
              )}

              {!activeFlyer.customImageUrl && missingPart(activeFlyer) && (
                <Alert>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    This picture {missingPart(activeFlyer)}.
                    <Button size="sm" disabled={isWritingSlide} onClick={() => onWriteFlyer(safeIdx)}>
                      {isWritingSlide ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Sparkles data-icon="inline-start" />}
                      Write it with AI
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {/* Download + visibility toggles */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-muted-foreground font-medium">Show:</span>
                  {([
                    { flag: "hideTag",      label: "Tag" },
                    { flag: "hideHeadline", label: "Headline" },
                    { flag: "hideSubtext",  label: "Description" },
                    { flag: "hideLogo",     label: "Logo" },
                  ] as const).map(({ flag, label }) => {
                    const isHidden = !!activeFlyer[flag]
                    return (
                      <button
                        key={flag}
                        onClick={() => onUpdateFlyer(safeIdx, { [flag]: !isHidden })}
                        className={cn(
                          "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors",
                          !isHidden
                            ? "bg-primary/10 border-primary/30 text-primary"
                            : "bg-muted border-border text-muted-foreground/50 line-through"
                        )}
                      >
                        {!isHidden ? <Eye className="size-2.5" /> : <EyeOff className="size-2.5" />}
                        {label}
                      </button>
                    )
                  })}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px] gap-1.5"
                  onClick={handleDownload}
                  disabled={isDownloading}
                >
                  <Download className="size-3.5" />
                  {isDownloading ? "Downloading…" : "Download PNG"}
                </Button>
              </div>

              {/* Always-editable flyer fields */}
              <div className="rounded-lg border bg-muted/30 divide-y divide-border/60">

                {activeFlyer.customImageUrl ? (
                  /* ── Custom uploaded image — only show replace option ── */
                  <div className="px-3 py-2.5 space-y-1.5">
                    <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                      Uploaded image
                    </label>
                    <label
                      htmlFor={`replace-custom-flyer-${safeIdx}`}
                      className="flex items-center gap-2.5 cursor-pointer rounded-lg border border-dashed border-muted-foreground/25 px-3 py-2 hover:border-primary/50 hover:bg-primary/5 transition-colors"
                    >
                      <Upload className="size-3.5 text-muted-foreground shrink-0" />
                      <span className="text-xs text-muted-foreground">Replace with a different image</span>
                      <input
                        id={`replace-custom-flyer-${safeIdx}`}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (!file) return
                          const url = URL.createObjectURL(file)
                          onUpdateFlyer(safeIdx, { customImageUrl: url })
                          e.target.value = ""
                        }}
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <SlideDesignFields
                      design={activeFlyer.design}
                      templateName={state.selectedFlyer.name}
                      onChange={(design) => onUpdateFlyer(safeIdx, { design })}
                    />

                    {/* Background image (per-flyer) */}
                    <div className="px-3 py-2.5 space-y-1.5">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                        Background image
                      </label>
                      {activeFlyer.imageUrl ? (
                        <div className="flex items-center gap-3">
                          <div className="size-10 rounded-md border bg-muted/40 overflow-hidden shrink-0">
                            <img src={activeFlyer.imageUrl} alt="" className="w-full h-full object-cover" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium truncate">{activeFlyer.isAutoPhoto ? "Free photo, found for you" : "Your picture"}</p>
                            <p className="text-[10px] text-muted-foreground">Used only here</p>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                            aria-label="Remove this picture"
                            onClick={() => onUpdateFlyer(safeIdx, { imageUrl: null, isAutoPhoto: false })}
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <label
                          htmlFor={`bg-image-flyer-${safeIdx}`}
                          className="flex items-center gap-2.5 cursor-pointer rounded-lg border border-dashed border-muted-foreground/25 px-3 py-2 hover:border-primary/50 hover:bg-primary/5 transition-colors"
                        >
                          <ImageIcon className="size-3.5 text-muted-foreground shrink-0" />
                          <div>
                            <p className="text-xs font-medium">Upload background</p>
                            <p className="text-[10px] text-muted-foreground">
                              {state.imagePreviewUrl ? "Override the shared image for this flyer only" : "Add a background image for this flyer"}
                            </p>
                          </div>
                          <input
                            id={`bg-image-flyer-${safeIdx}`}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0]
                              if (!file) return
                              const url = URL.createObjectURL(file)
                              onUpdateFlyer(safeIdx, { imageUrl: url, isAutoPhoto: false })
                              e.target.value = ""
                            }}
                          />
                        </label>
                      )}
                      {getFlyerBg(activeFlyer, safeIdx) && (
                        <RemoveBackground
                          key={`cutout-${activeFlyer.id}`}
                          url={getFlyerBg(activeFlyer, safeIdx)!}
                          onChange={(_, url) => onUpdateFlyer(safeIdx, { imageUrl: url, isAutoPhoto: false })}
                          className="w-full"
                        />
                      )}
                      <Button type="button" variant="outline" className="w-full" disabled={isFindingPhoto} onClick={handleAnotherPhoto}>
                        {isFindingPhoto ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Shuffle data-icon="inline-start" />}
                        {activeFlyer.imageUrl ? "Another photo" : "Find a photo for me"}
                      </Button>
                      <PhotoSearch
                        key={activeFlyer.id}
                        suggestion={activeFlyer.photoQuery ?? content.photoQuery}
                        onPick={(_, url) => onUpdateFlyer(safeIdx, { imageUrl: url, isAutoPhoto: false })}
                        className="w-full"
                      />
                    </div>

                    {/* Tag */}
                    <div className="px-3 py-2.5 space-y-1.5">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                        Tag / Category
                      </label>
                      <input
                        value={activeFlyer.categoryLabel ?? ""}
                        onChange={(e) => onUpdateFlyer(safeIdx, { categoryLabel: e.target.value || undefined })}
                        placeholder={`Default: "${state.selectedFlyer.categoryLabel ?? "BREAKING"}". Type to override`}
                        className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground/40"
                      />
                    </div>

                    {/* Headline */}
                    <div className="px-3 py-2.5 space-y-1.5">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                        Headline
                      </label>
                      <Textarea
                        value={activeFlyer.text}
                        onChange={(e) => onUpdateFlyer(safeIdx, { text: e.target.value })}
                        rows={2}
                        className="text-sm resize-none"
                        placeholder="Bold headline on the flyer…"
                      />
                    </div>

                    {/* Description */}
                    <div className="px-3 py-2.5 space-y-1.5">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                        Description
                      </label>
                      <Textarea
                        value={activeFlyer.subtext ?? ""}
                        onChange={(e) => onUpdateFlyer(safeIdx, { subtext: e.target.value || undefined })}
                        rows={2}
                        className="text-sm resize-none"
                        placeholder="Short description below the headline (optional)…"
                      />
                    </div>

                    {/* Typography */}
                    <div className="px-3 py-2.5 space-y-2">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                        Typography
                      </label>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {FLYER_FONTS.map((f) => {
                          const isActive = (activeFlyer.fontFamily ?? "") === (f.id === "default" ? "" : f.css)
                          return (
                            <button
                              key={f.id}
                              onClick={() => onUpdateFlyer(safeIdx, { fontFamily: f.id === "default" ? undefined : f.css })}
                              className={cn(
                                "shrink-0 px-3 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap",
                                isActive
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "border-border hover:border-primary/50 text-muted-foreground hover:text-foreground"
                              )}
                              style={{ fontFamily: f.id === "default" ? (brand.font ?? f.css) : f.css }}
                            >
                              {f.id === "default" && brand.font ? "Your brand font" : f.name}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Colors */}
                    <div className="px-3 py-2.5 space-y-2">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                        Colors
                      </label>
                      <div className="flex items-center gap-5">
                        <label className="flex items-center gap-2 cursor-pointer group">
                          <div className="relative">
                            <input
                              type="color"
                              value={headlineSwatch}
                              onChange={(e) => onUpdateFlyer(safeIdx, { headlineColor: e.target.value })}
                              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                              title="Headline color"
                            />
                            <div
                              className="w-7 h-7 rounded-md border-2 border-border group-hover:border-primary/60 transition-colors shadow-sm"
                              style={{ background: headlineSwatch }}
                            />
                          </div>
                          <span className="text-xs text-muted-foreground">Headline</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer group">
                          <div className="relative">
                            <input
                              type="color"
                              value={accentSwatch}
                              onChange={(e) => onUpdateFlyer(safeIdx, { accentColor: e.target.value })}
                              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                              title="Accent color"
                            />
                            <div
                              className="w-7 h-7 rounded-md border-2 border-border group-hover:border-primary/60 transition-colors shadow-sm"
                              style={{ background: accentSwatch }}
                            />
                          </div>
                          <span className="text-xs text-muted-foreground">Accent</span>
                        </label>
                        {(activeFlyer.headlineColor || activeFlyer.accentColor) && (
                          <button
                            onClick={() => onUpdateFlyer(safeIdx, { headlineColor: undefined, accentColor: undefined })}
                            className="text-[10px] text-muted-foreground hover:text-destructive transition-colors flex items-center gap-1"
                          >
                            <X className="size-2.5" />Reset
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* Logo — always shown regardless of flyer type */}
                <div className="px-3 py-2.5 space-y-2">
                  <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide block">
                    Logo
                  </label>
                  {state.logoPreviewUrl ? (
                    <div className="flex items-center gap-3">
                      <div className="size-10 rounded-md border bg-muted/40 overflow-hidden flex items-center justify-center shrink-0">
                        <img
                          src={state.logoPreviewUrl}
                          alt="Logo"
                          className="w-full h-full object-contain p-1"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-foreground truncate">{state.logoFile ? "Logo uploaded" : "Your brand logo"}</p>
                        <p className="text-[10px] text-muted-foreground">Use the toggle above to show/hide per flyer</p>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                        onClick={onClearLogo}
                      >
                        <X className="size-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <label
                      htmlFor="logo-upload"
                      className="flex items-center gap-2.5 cursor-pointer rounded-lg border border-dashed border-muted-foreground/25 px-3 py-2.5 hover:border-primary/50 hover:bg-primary/5 transition-colors"
                    >
                      <div className="size-7 rounded-md bg-muted flex items-center justify-center shrink-0">
                        <Upload className="size-3.5 text-muted-foreground" />
                      </div>
                      <div>
                        <p className="text-xs font-medium">Upload logo</p>
                        <p className="text-[10px] text-muted-foreground">PNG or SVG recommended — shown on all flyers</p>
                      </div>
                      <input
                        id="logo-upload"
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (!file) return
                          const url = URL.createObjectURL(file)
                          onSetLogo(file, url)
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Delete flyer */}
              {!isThread && content.flyers.length > 1 && (
                <button
                  onClick={() => {
                    onDeleteFlyer(safeIdx)
                    setActiveFlyerIdx(Math.max(0, safeIdx - 1))
                  }}
                  className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-destructive transition-colors"
                >
                  <Trash2 className="size-3" />
                  Remove {flyerName(safeIdx)}
                </button>
              )}
            </>
          )}

          {/* Hidden FlyerCanvas for EVERY flyer (including active) at platform-correct ratio.
              The visible preview above uses the template's native ratio for proportional display;
              these hidden canvases are what captureMedia actually reads for upload. */}
          {state.selectedFlyer && content.flyers.map((f, i) => {
            if (f.customImageUrl) return null
            return (
              <div
                key={f.id}
                aria-hidden="true"
                style={{ position: "fixed", left: -9999, top: 0, width: 200, overflow: "hidden", opacity: 0, pointerEvents: "none", zIndex: -1 }}
              >
                <FlyerCanvas
                  ref={(el) => { flyerRefs.current[i] = el }}
                  enableDownload
                  template={effectiveTemplate!}
                  {...canvasProps(f, i)}
                />
              </div>
            )
          })}
        </div>
      )}

      {/* ── Single uploaded image (no flyer / no custom flyer) ────────────────── */}
      {!state.selectedFlyer && !state.customFlyerPreviewUrl && state.imagePreviewUrl && (
        <div className="relative rounded-xl overflow-hidden border">
          <img src={state.imagePreviewUrl} alt="Uploaded image" className="w-full max-h-64 object-contain bg-muted/20" />
          <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-black/50 to-transparent px-3 py-2">
            <p className="text-[11px] text-white font-medium flex items-center gap-1.5">
              <ImageIcon className="size-3" />
              Your image
            </p>
          </div>
        </div>
      )}

      {/* ── Carousel images (no flyer template — plain multi-image carousel) ─────── */}
      {!state.selectedFlyer && !state.customFlyerPreviewUrl && state.imagePreviewUrls.length > 0 && (
        <div className="space-y-2">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
            {state.postType === "carousel" ? "Carousel" : "Photos and videos"}
          </span>
          <div className="grid grid-cols-3 gap-2">
            {state.imagePreviewUrls.map((url, idx) => (
              <div key={idx} className="relative aspect-square rounded-lg overflow-hidden border bg-muted">
                <MediaThumb url={url} isVideo={isVideo(idx)} alt={`${isVideo(idx) ? "Video" : "Photo"} ${idx + 1}`} className="size-full" />
                <button
                  type="button"
                  aria-label={`Remove ${isVideo(idx) ? "video" : "photo"} ${idx + 1}`}
                  onClick={() => onRemoveImage(idx)}
                  disabled={isBusy}
                  className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors"
                >
                  <X className="size-3.5" />
                </button>
                {/* A video has its own controls there */}
                {!isVideo(idx) && (
                  <div className="absolute bottom-0 left-0 right-0 bg-black/50 py-0.5 px-1">
                    <p className="text-[10px] text-white text-center">{state.postType === "carousel" ? "Slide" : "Photo"} {idx + 1}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Full-view modal ───────────────────────────────────────────────────── */}
      <Dialog open={showFullView} onOpenChange={setShowFullView}>
        <DialogContent className="max-w-xs sm:max-w-sm p-4 gap-3">
          <DialogHeader className="pb-0">
            <DialogTitle className="text-sm">
              {flyerName(safeIdx)} · Full View
            </DialogTitle>
          </DialogHeader>
          {activeFlyer && (
            activeFlyer.customImageUrl ? (
              <img
                src={activeFlyer.customImageUrl}
                alt={`Flyer ${safeIdx + 1}`}
                className="w-full rounded-xl shadow-lg block"
              />
            ) : effectiveTemplate ? (
              <FlyerCanvas
                template={effectiveTemplate}
                {...canvasProps(activeFlyer, safeIdx)}
                className="rounded-xl overflow-hidden shadow-lg"
              />
            ) : null
          )}
        </DialogContent>
      </Dialog>

      {/* ── X Thread ──────────────────────────────────────────────────────────── */}
      {state.platform === "x" && state.postType === "thread" && content.threadPosts && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label className="text-xs text-muted-foreground uppercase tracking-wide">
              Thread · {content.threadPosts.length} tweets
            </Label>
            <span className="text-[10px] text-muted-foreground">Each tweet ≤ 280 chars</span>
          </div>

          <div className="space-y-2">
            {content.threadPosts.map((post, idx) => {
              const length = postLength("x", post)
              const overLimit = length > 280
              return (
                <div key={idx} className="flex gap-3">
                  <div className="flex flex-col items-center shrink-0">
                    <div className="size-6 rounded-full bg-primary/15 flex items-center justify-center text-[10px] font-bold text-primary">
                      {idx + 1}
                    </div>
                    {idx < content.threadPosts!.length - 1 && (
                      <div className="w-0.5 flex-1 bg-border min-h-3 my-1" />
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5 pb-1">
                    <Textarea
                      value={post}
                      onChange={(e) => onUpdateThreadPost(idx, e.target.value)}
                      rows={3}
                      className="text-sm resize-none"
                      placeholder={`Tweet ${idx + 1}…`}
                    />
                    <div className="flex items-center justify-between">
                      <span className={cn("text-[10px] font-medium", overLimit ? "text-destructive" : "text-muted-foreground")}>
                        {length}/280{overLimit && " — over limit"}
                      </span>
                      {content.threadPosts!.length > 2 && (
                        <button
                          onClick={() => onDeleteThreadPost(idx)}
                          className="text-[10px] text-muted-foreground hover:text-destructive transition-colors flex items-center gap-1"
                        >
                          <Trash2 className="size-2.5" />Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <button
            onClick={onAddThreadPost}
            className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border hover:border-primary/50 hover:bg-primary/5 py-2.5 text-xs text-muted-foreground hover:text-primary transition-colors"
          >
            <Plus className="size-3.5" />Add tweet to thread
          </button>
        </div>
      )}

      {/* ── Variation picker (shown when AI returned multiple options) ─────────── */}
      {content.variations && content.variations.length > 1 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <RefreshCw className="size-3.5 text-muted-foreground" />
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              Pick a post · {content.variations.length} options
            </span>
          </div>
          <div className="flex gap-2 flex-wrap">
            {content.variations.map((v, i) => {
              // Compare ids, not text, so the choice stays marked after editing
              const isActive = v.variationId ? content.variationId === v.variationId : content.caption === v.caption
              return (
                <button
                  key={i}
                  onClick={() => onSelectVariation(i)}
                  disabled={isBusy}
                  className={cn(
                    "group flex-1 min-w-[120px] rounded-lg border px-3 py-2.5 text-left transition-colors",
                    isActive
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/50 hover:bg-muted/50"
                  )}
                >
                  <p className={cn(
                    "text-[10px] font-semibold mb-1",
                    isActive ? "text-primary" : "text-muted-foreground"
                  )}>
                    {v.strategy?.label ?? `Option ${i + 1}`}{isActive && " · Active"}
                  </p>
                  {v.strategy && (
                    <Badge variant="secondary" className="mb-1.5">{v.strategy.goal}</Badge>
                  )}
                  <p className="text-[11px] leading-snug line-clamp-2 text-foreground/80">
                    {v.caption.slice(0, 80)}{v.caption.length > 80 ? "…" : ""}
                  </p>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Caption / Tweet / Post ─────────────────────────────────────────────── */}
      {state.postType !== "thread" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>
              {cfg.captionLabel}
              {cfg.seoFold && (
                <span className="text-muted-foreground font-normal text-xs ml-1.5">
                  · first {cfg.seoFold} chars visible before "more"
                </span>
              )}
            </Label>
            <button
              onClick={handleCopyCaption}
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
            >
              <Copy className="size-3" />Copy
            </button>
          </div>

          <Textarea
            value={content.caption}
            onChange={(e) => onUpdateCaption(e.target.value)}
            rows={state.platform === "linkedin" ? 8 : state.platform === "instagram" ? 6 : 4}
            className="text-sm"
            placeholder={`Write your ${cfg.captionLabel.toLowerCase()} here…`}
          />

          <div className="flex items-center justify-between">
            <span className={cn("text-[10px] font-medium", isOverLimit ? "text-destructive" : "text-muted-foreground")}>
              {captionLength.toLocaleString()} / {cfg.charLimit.toLocaleString()} chars
              {isOverLimit && " — over limit"}
            </span>
            {cfg.seoFold && (
              <span className="text-[10px] text-amber-600 dark:text-amber-400">
                First {cfg.seoFold} chars shown without tapping "more"
              </span>
            )}
          </div>
        </div>
      )}

      {/* ── Hashtags ─────────────────────────────────────────────────────────── */}
      {content.hashtags.length > 0 && (
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">
            <Hash className="size-3 inline mr-1" />
            Hashtags
            <span className="ml-1 text-muted-foreground/60">
              ({cfg.hashtagRange[0]}–{cfg.hashtagRange[1]} recommended for {PLATFORM_LABELS[state.platform]})
            </span>
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {content.hashtags.map((tag) => (
              <Badge key={tag} asChild variant={hasHashtag(hashtagText, tag) ? "default" : "outline"}>
                <button type="button" aria-pressed={hasHashtag(hashtagText, tag)} onClick={() => toggleHashtag(tag)}>
                  #{tag.replace(/^#+/, "")}
                </button>
              </Badge>
            ))}
          </div>
        </div>
      )}

      {crossPost}

      <Separator />

      {/* ── Actions ──────────────────────────────────────────────────────────── */}
      {onPublishNow && (
        <Button
          onClick={onPublishNow}
          disabled={isPublishing || isBusy}
          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          {isPublishing ? (
            <Loader2 className="size-3.5 mr-1.5 animate-spin" />
          ) : (
            <Zap data-icon="inline-start" />
          )}
          {isPublishing ? "Publishing…" : "Publish Now"}
        </Button>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Button onClick={onSchedule} disabled={isBusy} className="col-span-3 sm:col-span-1">
          {isBusy && !isPublishing
            ? <Loader2 data-icon="inline-start" className="animate-spin" />
            : <CalendarDays data-icon="inline-start" />}
          Schedule
        </Button>
        <Button variant="outline" onClick={onSaveDraft} disabled={isBusy}>
          <BookmarkIcon data-icon="inline-start" />
          Save Draft
        </Button>
        <Button variant="outline" onClick={onDuplicate} disabled={isBusy}>
          <Copy data-icon="inline-start" />
          Duplicate
        </Button>
      </div>
    </div>
  )
}
