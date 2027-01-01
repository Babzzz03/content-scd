"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import { ArrowLeft, ArrowRight, Sparkles, Loader2, Info, Zap } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { WizardProgress } from "./wizard-progress"
import { StepPostType } from "./step-post-type"
import { StepAIInput } from "./step-ai-input"
import { StepFlyerSelect } from "./step-flyer-select"
import { StepImageUpload } from "./step-image-upload"
import { StepPreview } from "./step-preview"
import type { FlyerCanvasHandle } from "./flyer-canvas"
import { CrossPostPanel } from "./cross-post-panel"
import { ScheduleDatePicker } from "./schedule-date-picker"
import { generatePostContent, generateSlide } from "@/lib/ai-mock"
import { findPhoto, needsPhoto } from "@/lib/auto-photo"
import { ApiError } from "@/lib/api/client"
import { brandVoiceApi } from "@/lib/api/brand-voice"
import { useBrandVoice } from "@/hooks/use-brand-voice"
import { useCrossPosts } from "@/hooks/use-cross-posts"
import { useImageData } from "@/hooks/use-image-data"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { PLATFORM_CONFIG } from "@/lib/types"
import { blankFlyer, imagesEveryTweet, isSlidePost, postedFlyerCount } from "@/lib/flyer-slides"
import { FLYER_FONTS } from "@/lib/flyer-fonts"
import { canFlip, pickStyle, rankStyles, rememberStyle, shapedFor } from "@/lib/flyer-style"
import { POINT_LOOKS, missingPart, nextLook } from "@/lib/slide-designs"
import { FlyerBrandContext } from "@/components/post-wizard/flyer-layouts"
import { usePostsContext } from "@/lib/posts-context"
import { useAIProvider } from "@/lib/ai-provider-context"
import { useAccounts } from "@/lib/accounts-context"
import { canExtensionPublish } from "@/lib/extension"
import type {
  Platform,
  PostType,
  PostWizardState,
  WizardStep,
  FlyerTemplate,
  GeneratedPostContent,
  FlyerContent,
  ContentTone,
} from "@/lib/types"
import { toast } from "sonner"

const ALL_PLATFORMS: Platform[] = ["instagram", "x", "linkedin"]

type SendAction = "schedule" | "draft" | "publish"

/** The full text of the post, which is what the other platforms' versions are written from. */
function crossPostSource(state: PostWizardState, content: GeneratedPostContent): string {
  if (state.postType === "thread" && content.threadPosts?.length) return content.threadPosts.join("\n\n")
  // A story caption is only a few words, so its flyer carries the message
  if (state.postType === "story") {
    const flyer = content.flyers[0]
    return [state.aiInput.topic, flyer?.text, flyer?.subtext, content.caption].filter(Boolean).join("\n")
  }
  return content.caption
}

const STEP_ORDER: WizardStep[] = [
  "post-type",
  "ai-input",
  "flyer-select",
  "image-upload",
  "preview",
]

const INITIAL_STATE = (platform: Platform): PostWizardState => ({
  platform,
  postType: null,
  aiInput: {
    topic: "",
    tone: "professional",
    useBrandVoice: true,
    additionalContext: "",
  },
  selectedFlyer: null,
  imageFile: null,
  imagePreviewUrl: null,
  imageFiles: [],
  imagePreviewUrls: [],
  customFlyerFile: null,
  customFlyerPreviewUrl: null,
  logoFile: null,
  logoPreviewUrl: null,
  generatedContent: null,
  scheduledAt: null,
  step: "post-type",
})

/** Posts that can carry a picture get the step to upload one */
const TYPES_WITH_MEDIA = ["carousel", "image", "single", "story", "reel"]
const hasMediaStep = (state: PostWizardState) =>
  !state.customFlyerFile && (Boolean(state.selectedFlyer?.hasImageSlot) || TYPES_WITH_MEDIA.includes(state.postType ?? ""))

function canAdvance(state: PostWizardState): boolean {
  switch (state.step) {
    case "post-type":
      return state.postType !== null
    case "ai-input":
      // topic is optional when brand voice is active
      return state.aiInput.useBrandVoice || state.aiInput.topic.trim().length > 0
    case "flyer-select":
      return true // always can advance (can skip flyer)
    case "image-upload":
      return true // image is optional
    case "preview":
      return false
    default:
      return false
  }
}

// ─── Prefill Types ────────────────────────────────────────────────────────────
export interface PostWizardPrefill {
  platform: Platform
  postType: PostType
  topic: string
  /** Empty leaves it to the brand voice */
  tone?: ContentTone
  caption: string
  hashtags: string[]
  imagePrompt?: string
  /** One of POST_KINDS, or empty for a mix */
  kind?: string
  /** The day and time a plan has for it. It can still be changed */
  scheduleFor?: Date
  postNow?: boolean  // if true, skip to preview immediately after generation
}

/** A finished post brought in from somewhere else. It opens in the editor as it is, with no AI step. */
export interface ImportedPost {
  text: string
  /** Photos and videos, in order */
  media: { file: File; previewUrl: string }[]
  /** Where it came from, for the note at the top */
  from: string
}

const isVideoFile = (file?: File) => Boolean(file?.type.startsWith("video/"))

/** The post type that fits a plain post with this many pictures. */
const plainPostType = (platform: Platform, pictures: number): PostType =>
  platform === "linkedin" ? (pictures ? "image" : "text")
  : platform === "instagram" && pictures > 1 ? "carousel"
  : "single"

function importedState(platform: Platform, { text, media }: ImportedPost): PostWizardState {
  const initial = INITIAL_STATE(platform)
  const firstPhoto = media.find((m) => !isVideoFile(m.file))
  const headline = text.split("\n")[0]
  return {
    ...initial,
    // "text" has no photo step, and the user may want to add one
    postType: platform === "linkedin" ? "image" : plainPostType(platform, media.length),
    // Going back to the AI step rewrites this post rather than starting from nothing
    aiInput: { ...initial.aiInput, topic: text },
    imageFiles: media.map((m) => m.file),
    imagePreviewUrls: media.map((m) => m.previewUrl),
    stylePicked: true,
    generatedContent: {
      caption: text,
      // Only used if the user goes back and picks a flyer design
      flyers: [{ id: "f1", text: headline.length > 80 ? `${headline.slice(0, 80).replace(/\s+\S*$/, "")}…` : headline, imageUrl: firstPhoto?.previewUrl }],
      imageSuggestion: "",
      hashtags: [],
    },
    step: "preview",
  }
}

interface PostWizardProps {
  platform: Platform
  open: boolean
  onClose: () => void
  /** After it was scheduled, published or saved as a draft */
  onSent?: () => void
  prefill?: PostWizardPrefill
  imported?: ImportedPost
}

export function PostWizard({ platform, open, onClose, onSent, prefill, imported }: PostWizardProps) {
  const { brandVoice, hasBrandVoice } = useBrandVoice()
  // Writing a post takes seconds, and on a slow connection the brand can arrive
  // in that time. The pick has to use the brand as it is then, not at the click.
  const [newPin, setNewPin] = useState<string | null>(null)
  const flyerPin = newPin ?? brandVoice.flyerPin
  const brandStyle = useRef({ look: brandVoice.flyerLook, pin: flyerPin })
  useEffect(() => { brandStyle.current = { look: brandVoice.flyerLook, pin: flyerPin } }, [brandVoice.flyerLook, flyerPin])

  const handlePin = async (id: string) => {
    try {
      await brandVoiceApi.pinFlyer(id)
      setNewPin(id)
      toast.success(id ? "Every new flyer will use this design" : "Flyers will vary again", {
        description: id ? "You can change this here or in Brand Voice." : undefined,
      })
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "That could not be saved. Please try again.")
    }
  }
  // Build initial state considering prefill
  const buildInitialState = (): PostWizardState => {
    if (imported) return importedState(platform, imported)
    if (!prefill) return INITIAL_STATE(platform)

    // Prefill the topic + additional context so AI can generate fresh content
    return {
      platform: prefill.platform,
      postType: prefill.postType,
      aiInput: {
        topic: prefill.topic,
        tone: prefill.tone ?? INITIAL_STATE(platform).aiInput.tone,
        tonePicked: Boolean(prefill.tone),
        strategyId: prefill.kind,
        useBrandVoice: true,
        additionalContext: prefill.caption, // idea caption becomes additional context
      },
      selectedFlyer: null,
      imageFile: null,
      imagePreviewUrl: null,
      imageFiles: [],
      imagePreviewUrls: [],
      customFlyerFile: null,
      customFlyerPreviewUrl: null,
      logoFile: null,
      logoPreviewUrl: null,
      generatedContent: null, // always generate fresh — never skip AI step
      scheduledAt: null,
      step: "ai-input",
    }
  }

  const [state, setState] = useState<PostWizardState>(() => buildInitialState())
  const initialSteps = (): WizardStep[] => (imported ? STEP_ORDER.slice(0, -1) : prefill ? ["post-type"] : [])
  const [completedSteps, setCompletedSteps] = useState<WizardStep[]>(initialSteps)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isPublishing, setIsPublishing] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const sendingRef = useRef(false)
  // Platforms that already have this post, after another one failed
  const [finished, setFinished] = useState<Platform[]>([])
  const crossPosts = useCrossPosts()
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  const { addScheduledPost, publishNow, handOverNew } = usePostsContext()
  const { activeProvider } = useAIProvider()
  const { getAccount } = useAccounts()
  const flyerCanvasRefs = useRef<(FlyerCanvasHandle | null)[]>([])

  // What the text on screen was written for. Going back must not throw it away
  const writtenAtStart = (from: PostWizardState) => (from.generatedContent ? { postType: from.postType, input: JSON.stringify(from.aiInput) } : null)
  const [written, setWritten] = useState<{ postType: PostType | null; input: string } | null>(() => writtenAtStart(state))
  const inputKey = JSON.stringify(state.aiInput)
  const hasText = Boolean(state.generatedContent) && written?.postType === state.postType
  const isInputChanged = written?.input !== inputKey

  // ─── Photos that find themselves ────────────────────────────────────────────

  const [photosLeft, setPhotosLeft] = useState(0)
  const [isWritingSlide, setIsWritingSlide] = useState(false)
  // Goes up with every new post, so a slow photo cannot land on the wrong one
  const photoRun = useRef(0)
  const takenPhotos = useRef(new Set<number>())

  const setPhoto = (id: string, imageUrl: string) => {
    const place = (f: FlyerContent) => (f.id === id && needsPhoto(f) ? { ...f, imageUrl, isAutoPhoto: true } : f)
    setState((prev) => prev.generatedContent ? {
      ...prev,
      generatedContent: {
        ...prev.generatedContent,
        flyers: prev.generatedContent.flyers.map(place),
        // Kept with the variation too, for when the user comes back to it
        variations: prev.generatedContent.variations?.map((v) => ({ ...v, flyers: v.flyers.map(place) })),
      },
    } : prev)
  }

  const fillPhotos = async (flyers: FlyerContent[]) => {
    const wanted = flyers.filter(needsPhoto)
    if (!wanted.length) return
    const run = photoRun.current
    setPhotosLeft((n) => n + wanted.length)
    await Promise.all(wanted.map(async ({ id, photoQuery }) => {
      try {
        const url = await findPhoto(photoQuery!, takenPhotos.current)
        if (url && run === photoRun.current) setPhoto(id, url)
      } catch (err) {
        // The design looks finished without one, and the user can still add their own
        console.warn("[PHOTO]", err instanceof Error ? err.message : err)
      } finally {
        if (run === photoRun.current) setPhotosLeft((n) => n - 1)
      }
    }))
  }

  /** A freshly written post takes the place of the one before */
  const acceptPost = (from: PostWizardState, generated: GeneratedPostContent, step: WizardStep) => {
    // A new post gets a new pick, unless the user has already chosen for themselves
    const selectedFlyer = from.stylePicked ? from.selectedFlyer : pickStyle(from.platform, from.postType, generated, brandStyle.current)
    updateState({ generatedContent: generated, step, selectedFlyer })
    setWritten({ postType: from.postType, input: JSON.stringify(from.aiInput) })
    photoRun.current += 1
    takenPhotos.current = new Set()
    setPhotosLeft(0)
    if (selectedFlyer) void fillPhotos(generated.flyers)
  }

  // The saved logo is used until the user picks another one or removes it
  const brandLogo = useImageData(brandVoice.logoUrl)
  const logoPreviewUrl = state.logoPreviewUrl ?? brandLogo
  const brandColor = brandVoice.primaryColor ?? ""
  const usesBrandColors = state.brandColors !== false
  const flyerBrand = useMemo(() => ({
    name: brandVoice.brandName,
    color: usesBrandColors ? brandColor : "",
    font: brandVoice.flyerFont ? FLYER_FONTS.find((f) => f.id === brandVoice.flyerFont)?.css : undefined,
    website: (brandVoice.websiteUrl ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, ""),
  }), [brandVoice.brandName, brandVoice.websiteUrl, brandVoice.flyerFont, brandColor, usesBrandColors])

  const currentStepIdx = STEP_ORDER.indexOf(state.step)

  // Auto-generate when opened with postNow=true (skip manual "Generate" click)
  // React runs effects twice while developing, and each run would pay for a post
  const hasAutoStarted = useRef(false)
  useEffect(() => {
    if (!open || !prefill?.postNow || isGenerating || hasAutoStarted.current) return
    const currentState = state
    if (currentState.step !== "ai-input" || currentState.generatedContent) return
    hasAutoStarted.current = true
    setIsGenerating(true)
    generatePostContent(currentState, activeProvider?.id ?? null)
      .then((generated) => {
        acceptPost(currentState, generated, "preview")
        markStepComplete("ai-input")
        markStepComplete("flyer-select")
        markStepComplete("image-upload")
      })
      .catch((err) => {
        console.error("[AUTO-GENERATE]", err)
        const message = err instanceof ApiError ? err.message : "Something went wrong. Please try again."
        setAiError(message)
      })
      .finally(() => setIsGenerating(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const updateState = (updates: Partial<PostWizardState>) => {
    setState((prev) => ({ ...prev, ...updates }))
  }

  const markStepComplete = (step: WizardStep) => {
    setCompletedSteps((prev) => (prev.includes(step) ? prev : [...prev, step]))
  }

  /** Any step that has something to show, forwards as well as back */
  const canOpen = (step: WizardStep) => {
    if (isGenerating || isSending) return false
    if (step === "post-type") return true
    if (step === "ai-input") return state.postType !== null
    return hasText && (step !== "image-upload" || hasMediaStep(state))
  }

  const handleNext = async ({ keepText = false } = {}) => {
    markStepComplete(state.step)

    if (state.step === "ai-input" && !keepText) {
      setIsGenerating(true)
      try {
        const generated = await generatePostContent(state, activeProvider?.id ?? null)
        acceptPost(state, generated, "flyer-select")
        crossPosts.reset()
        setFinished([])
        const providerLabel = activeProvider ? ` via ${activeProvider.id}` : ""
        toast.success("AI content generated!", { description: `Review and customise below${providerLabel}` })
      } catch (err) {
        console.error("[AI ERROR]", err)
        const message = err instanceof ApiError ? err.message : "Something went wrong. Please try again."
        setAiError(message)
      } finally {
        setIsGenerating(false)
      }
      return
    }

    // Decide whether to show the image-upload step:
    // - Custom flyer uploaded → flyer IS the media, skip upload
    // - Flyer with image slot selected → need upload for the background photo
    // - No flyer + post type needs media (carousel, image, single, story, reel) → show upload
    // - No flyer + text-only post type → skip upload
    if (state.step === "flyer-select" && !hasMediaStep(state)) {
      updateState({ step: "preview" })
      return
    }

    const nextIdx = currentStepIdx + 1
    if (nextIdx < STEP_ORDER.length) {
      updateState({ step: STEP_ORDER[nextIdx] })
    }
  }

  const handleBack = () => {
    if (state.step === "preview" && !hasMediaStep(state)) {
      updateState({ step: "flyer-select" })
      return
    }
    const prevIdx = currentStepIdx - 1
    if (prevIdx >= 0) {
      updateState({ step: STEP_ORDER[prevIdx] })
    }
  }

  const handleClose = () => {
    const fresh = buildInitialState()
    setState(fresh)
    setCompletedSteps(initialSteps())
    setWritten(writtenAtStart(fresh))
    photoRun.current += 1
    setPhotosLeft(0)
    crossPosts.reset()
    setFinished([])
    onClose()
  }

  const postedFlyers = (state.generatedContent?.flyers ?? []).slice(0, postedFlyerCount(state))

  // Capture all media to upload: every flyer that gets posted, or the user's own files.
  // A flyer that cannot be captured stops the send. Skipping it would post a
  // carousel with a missing slide, or put a picture on the wrong tweet.
  const captureMedia = async (): Promise<File[]> => {
    if (state.selectedFlyer) {
      const slides: File[] = []
      for (const [i, flyer] of postedFlyers.entries()) {
        if (flyer.customImageUrl) {
          const blob = await (await fetch(flyer.customImageUrl)).blob()
          slides.push(new File([blob], `custom-flyer-${i + 1}.png`, { type: blob.type }))
          continue
        }
        const file = await flyerCanvasRefs.current[i]?.captureAsFile(`flyer-${i + 1}.png`)
        if (!file) throw new Error(`Picture ${i + 1} could not be prepared. Please try again.`)
        slides.push(file)
      }
      return slides
    }
    if (state.customFlyerFile) {
      return state.imageFiles.length > 0
        ? [state.customFlyerFile, ...state.imageFiles]
        : [state.customFlyerFile]
    }
    if (state.imageFiles.length > 0) return state.imageFiles
    if (state.imageFile) return [state.imageFile]
    return []
  }

  const mediaCount = state.selectedFlyer
    ? postedFlyers.length
    : state.customFlyerFile
      ? 1 + state.imageFiles.length
      : state.imageFiles.length || (state.imageFile ? 1 : 0)

  // ─── Sharing on other platforms ─────────────────────────────────────────────

  const otherPlatforms = ALL_PLATFORMS.filter((p) => p !== state.platform)
  const crossPlatforms = otherPlatforms.filter((p) => crossPosts.versions[p] && !finished.includes(p))

  const writeCrossPosts = (targets: Platform[], content = state.generatedContent) => {
    if (!content || !targets.length) return
    crossPosts.write({
      targets,
      from: state.platform,
      source: crossPostSource(state, content),
      useBrandVoice: state.aiInput.useBrandVoice,
    })
  }

  // ─── Schedule, save or publish on every chosen platform ─────────────────────

  const targets = [...(finished.includes(state.platform) ? [] : [state.platform]), ...crossPlatforms]

  /** Check everything before sending anything, so one platform cannot go out alone by accident. */
  const canSend = (action: SendAction): boolean => {
    const refuse = (title: string, description: string) => {
      toast.error(title, { description })
      return false
    }
    const names = (list: Platform[]) => list.map((p) => PLATFORM_LABELS[p]).join(" and ")

    const unfinished = crossPlatforms.filter((p) => crossPosts.versions[p]?.status !== "ready" || !crossPosts.versions[p]?.text.trim())
    if (unfinished.length) {
      return refuse(`The ${names(unfinished)} version is not ready`, "Wait for it to finish, try again, or switch it off")
    }
    if (action === "draft") return true

    if (photosLeft > 0) return refuse("Photos are still being added", "Give it a few seconds, then try again")
    const problems = state.selectedFlyer ? postedFlyers.map(missingPart) : []
    const incomplete = problems.findIndex(Boolean)
    if (incomplete >= 0) {
      return refuse(`Picture ${incomplete + 1} ${problems[incomplete]}`, "Fill it in, choose another design, or remove it")
    }

    const unconnected = targets.filter((p) => !getAccount(p).connected || !getAccount(p).accountId)
    if (unconnected.length) {
      return refuse("Account not connected", `Go to Settings → Platform Connections to connect ${names(unconnected)} first`)
    }
    if (state.platform === "linkedin" && mediaCount > 1 && !state.selectedFlyer && state.imageFiles.some(isVideoFile)) {
      return refuse("LinkedIn takes a video on its own", "Remove the video, or remove everything else")
    }
    if (targets.includes("instagram") && !mediaCount) {
      return refuse("Instagram needs a picture or video", state.platform === "instagram"
        ? "Go back and add a flyer or photo"
        : "Go back and add a flyer or photo, or switch Instagram off")
    }
    return true
  }

  const payloadFor = (platform: Platform, media: File[]) => {
    const content = state.generatedContent
    if (platform === state.platform) {
      return {
        platform,
        // Photos may have been added or removed since the import
        postType: imported && state.postType !== "thread" && state.postType !== "story"
          ? plainPostType(platform, media.length)
          : state.postType ?? "single",
        content: content?.caption ?? state.aiInput.topic,
        caption: content?.caption,
        threadParts: content?.threadPosts ?? undefined,
        mediaFiles: media,
      }
    }
    const text = crossPosts.versions[platform]?.text ?? ""
    // The LinkedIn automation attaches one picture
    const files = media.slice(0, platform === "linkedin" ? 1 : PLATFORM_CONFIG[platform].imageMax)
    return { platform, postType: plainPostType(platform, files.length), content: text, caption: text, mediaFiles: files }
  }

  const send = async (action: SendAction, date?: Date) => {
    // State updates too late to stop a double click, which would post everything twice
    if (sendingRef.current || !canSend(action)) return
    sendingRef.current = true
    if (action === "publish" && targets.includes("x") && !(await canExtensionPublish())) {
      sendingRef.current = false
      toast.error("Posting to X needs your computer", {
        description: "Use Chrome with the newest PostFlow extension. Or schedule the post, and hand it over there later.",
        duration: 10_000,
      })
      return
    }
    setIsSending(true)
    setIsPublishing(action === "publish")
    setShowDatePicker(false)

    const done: Platform[] = []
    const scheduledIds: string[] = []
    let xPostId: string | null = null
    const problems: string[] = []
    let failures = 0
    try {
      const media = await captureMedia()
      for (const platform of targets) {
        try {
          if (platform === "instagram" && platform !== state.platform && !media.length) {
            throw new Error("the picture could not be prepared")
          }
          const post = await addScheduledPost({
            ...payloadFor(platform, media),
            hashtags: [],
            ...(action === "draft"
              ? { status: "draft" as const }
              : { platformAccountId: getAccount(platform).accountId, status: "scheduled" as const, scheduledAt: date }),
          })
          // Saved from here on, so a retry must not create it again
          done.push(platform)
          if (action === "schedule") scheduledIds.push(post.id)
          if (action === "publish" && platform === "x") xPostId = post.id
          else if (action === "publish") {
            await publishNow(post.id, platform).catch(() => {
              problems.push(`${PLATFORM_LABELS[platform]} was saved but did not start. Use Reschedule on the Schedule page to send it.`)
            })
          }
        } catch (err) {
          failures++
          problems.push(`${PLATFORM_LABELS[platform]}: ${err instanceof Error ? err.message : "something went wrong"}`.replace(/\.?$/, "."))
        }
      }
    } catch (err) {
      failures++
      problems.push(err instanceof Error ? err.message : "The picture could not be prepared")
    } finally {
      sendingRef.current = false
      setIsSending(false)
      setIsPublishing(false)
    }

    const several = done.length > 1 ? ` on ${done.length} platforms` : ""
    if (problems.length) {
      const saved = done.length ? `Done: ${done.map((p) => PLATFORM_LABELS[p]).join(", ")}. ` : ""
      const retry = done.length && failures ? " Press the button again to retry only what failed." : ""
      toast.error(done.length ? "Some platforms need attention" : "Nothing was sent", {
        description: `${saved}${problems.join(" ")}${retry}`,
        duration: 15000,
      })
    } else if (action === "schedule" && date) {
      toast.success(`Post scheduled${several}!`, {
        description: date.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
      })
    } else if (action === "publish") {
      // X says itself how it went
      if (done.some((p) => p !== "x")) toast.success("Publishing started!", {
        description: "Your post is being published. This may take up to a minute.",
        duration: 6000,
      })
    } else {
      toast.success(several ? `Saved as drafts${several}` : "Saved as draft")
    }

    // Goes on after this window has closed, and says itself how it went
    void handOverNew(scheduledIds)
    if (xPostId) void publishNow(xPostId, "x")

    if (done.length && state.selectedFlyer) rememberStyle(state.selectedFlyer)
    if (failures) setFinished((prev) => [...prev, ...done])
    else {
      onSent?.()
      handleClose()
    }
  }

  // Checked before the date picker opens, so nobody picks a date only to be refused
  const handleSchedule = () => {
    if (canSend("schedule")) setShowDatePicker(true)
  }

  const handleSelectVariation = (idx: number) => {
    const variations = state.generatedContent?.variations
    if (!variations || !variations[idx]) return
    // Swap active content to the selected variation, preserve the variations list
    updateState({
      generatedContent: {
        ...variations[idx],
        variations,
      },
    })
    if (state.selectedFlyer) void fillPhotos(variations[idx].flyers)
    // The other platforms' versions belong to the post that was just replaced
    writeCrossPosts(crossPlatforms, variations[idx])
  }

  // ─── Slides that write themselves ───────────────────────────────────────────

  const editFlyers = (change: (flyers: FlyerContent[]) => FlyerContent[]) =>
    setState((prev) => prev.generatedContent
      ? { ...prev, generatedContent: { ...prev.generatedContent, flyers: change(prev.generatedContent.flyers) } }
      : prev)

  const writeSlide = async <T,>(place: (slide: Awaited<ReturnType<typeof generateSlide>>) => T): Promise<T | null> => {
    setIsWritingSlide(true)
    try {
      return place(await generateSlide(state))
    } catch (err) {
      toast.error("The slide could not be written", { description: err instanceof Error ? err.message : "Please try again." })
      return null
    } finally {
      setIsWritingSlide(false)
    }
  }

  /** Returns where the new slide is. It goes before the closing, which has to stay last. */
  const handleAddFlyer = async () => {
    const flyers = state.generatedContent?.flyers ?? []
    const at = flyers.at(-1)?.design?.layout === "closing" ? flyers.length - 1 : flyers.length
    return writeSlide((slide) => {
      const points = flyers.filter((f) => f.design?.layout === "point")
      const numbers = points.flatMap((f) => f.design?.number ?? [])
      const isPoint = slide.design?.layout === "point"
      const added: FlyerContent = {
        ...blankFlyer(flyers),
        ...slide,
        ...(isPoint && slide.design && { design: {
          ...slide.design,
          variant: ((points.at(-1)?.design?.variant ?? -1) + 1) % POINT_LOOKS.length,
          // Goes on counting where the list stopped
          ...(numbers.length > 1 && { number: Math.max(...numbers) + 1 }),
        } }),
      }
      editFlyers((list) => [...list.slice(0, at), added, ...list.slice(at)])
      if (state.selectedFlyer) void fillPhotos([added])
      return at
    })
  }

  /** Words for a slide that has none */
  const handleWriteFlyer = async (idx: number) => {
    const flyer = state.generatedContent?.flyers[idx]
    if (!flyer) return
    await writeSlide((slide) => {
      const filled: FlyerContent = { ...flyer, ...slide, design: slide.design && { variant: flyer.design?.variant ?? 0, ...slide.design } }
      editFlyers((list) => list.map((f) => (f.id === flyer.id ? filled : f)))
      if (state.selectedFlyer) void fillPhotos([filled])
    })
  }

  const handleAnotherPhoto = async (idx: number) => {
    const flyer = state.generatedContent?.flyers[idx]
    const query = flyer?.photoQuery ?? state.generatedContent?.photoQuery
    if (!flyer || !query) return
    try {
      const url = await findPhoto(query, takenPhotos.current)
      if (!url) {
        toast.info("No other photo found", { description: "Search with your own words below." })
        return
      }
      editFlyers((list) => list.map((f) => (f.id === flyer.id ? { ...f, imageUrl: url, isAutoPhoto: true } : f)))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No photo could be loaded. Please try again.")
    }
  }

  /**
   * The same words in the same style, arranged differently: the cover turns
   * around and every slide moves on to its next arrangement.
   */
  const handleAnotherLook = () => {
    const { selectedFlyer, generatedContent } = state
    if (!selectedFlyer || !generatedContent) return
    const flyers = generatedContent.flyers.map(nextLook)
    const hasSlides = flyers.some((f, i) => f !== generatedContent.flyers[i])
    let next = canFlip(selectedFlyer) ? { ...selectedFlyer, flipped: !selectedFlyer.flipped } : selectedFlyer
    if (next === selectedFlyer && !hasSlides) {
      // This design has one arrangement only, so the next best design takes over
      const ranked = rankStyles({ mood: generatedContent.mood, kind: generatedContent.strategy?.id, postType: state.postType, look: brandVoice.flyerLook })
      const at = ranked.findIndex((t) => t.id === selectedFlyer.id)
      next = shapedFor(ranked[(at + 1) % ranked.length], state.platform, state.postType)
    }
    updateState({ selectedFlyer: next, generatedContent: { ...generatedContent, flyers } })
  }

  const handleSetLogo = (file: File, url: string) => {
    updateState({ logoFile: file, logoPreviewUrl: url })
  }

  const handleClearLogo = () => {
    updateState({ logoFile: null, logoPreviewUrl: "" })
  }

  const handleDuplicate = async () => {
    const content = state.generatedContent
    try {
      await addScheduledPost({
        platform: state.platform,
        postType: state.postType ?? "single",
        content: content?.caption ?? state.aiInput.topic,
        caption: content?.caption,
        hashtags: [],
        threadParts: content?.threadPosts ?? undefined,
        status: "draft",
        mediaFiles: await captureMedia(),
      })
      toast.info("Post duplicated", { description: "A copy has been saved to your drafts" })
      handleClose()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to duplicate post")
    }
  }

  const isFirstStep = currentStepIdx === 0
  const isPreviewStep = state.step === "preview"

  return (
    <FlyerBrandContext.Provider value={flyerBrand}>
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="max-w-xl sm:max-w-2xl lg:max-w-3xl max-h-[90vh] flex flex-col p-0 gap-0">
        {/* Header */}
        <DialogHeader className="px-6 pt-5 pb-4 border-b shrink-0">
          <div className="flex items-center gap-2">
            <DialogTitle className="text-base">Create Post</DialogTitle>
            {prefill?.postNow && (
              <Badge variant="secondary" className="text-[10px] h-5 px-1.5 gap-1">
                <Zap className="size-2.5" />
                Auto-post
              </Badge>
            )}
          </div>
          <div className="mt-3">
            <WizardProgress
              currentStep={state.step}
              completedSteps={completedSteps}
              canOpen={canOpen}
              onOpen={(step) => updateState({ step })}
            />
          </div>
        </DialogHeader>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {/* Prefill banner */}
          {prefill && state.step === "ai-input" && (
            <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30 px-4 py-3 mb-4">
              <Info className="size-3.5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-xs text-blue-700 dark:text-blue-300">
                {hasText
                  ? "Your post is written. Change something here and write it again, or continue with the text you have."
                  : "Filled in from your post idea. Change what you like, then generate your post."}
              </p>
            </div>
          )}

          {imported && (
            <div className="flex items-start gap-2 rounded-lg border bg-muted/50 px-4 py-3 mb-4">
              <Info className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-xs text-muted-foreground">
                Imported from {imported.from}. Edit it here, or press <strong>Back</strong> to change the photos and videos, use a flyer instead or have the AI rewrite it.
              </p>
            </div>
          )}

          {state.step === "post-type" && (
            <StepPostType
              platform={state.platform}
              selected={state.postType}
              onSelect={(type) => updateState({ postType: type })}
            />
          )}

          {state.step === "ai-input" && (
            <StepAIInput
              platform={state.platform}
              postType={state.postType}
              aiInput={state.aiInput}
              hasBrandVoice={hasBrandVoice}
              brandVoice={brandVoice}
              onChange={(updates) =>
                updateState({ aiInput: { ...state.aiInput, ...updates } })
              }
            />
          )}

          {state.step === "flyer-select" && (
            <StepFlyerSelect
              platform={state.platform}
              postType={state.postType}
              selected={state.selectedFlyer}
              customFlyerPreviewUrl={state.customFlyerPreviewUrl}
              logoUrl={logoPreviewUrl}
              brandColor={brandColor}
              usesBrandColors={usesBrandColors}
              onUseBrandColors={(brandColors) => updateState({ brandColors })}
              content={state.generatedContent}
              isAutoPicked={!state.stylePicked}
              brandLook={brandVoice.flyerLook}
              pin={flyerPin}
              onPin={hasBrandVoice ? handlePin : undefined}
              onSelect={(flyer) => {
                updateState({ selectedFlyer: flyer, stylePicked: true, customFlyerFile: null, customFlyerPreviewUrl: null })
                // Without a design there were no pictures to find photos for
                if (!state.selectedFlyer && state.generatedContent) void fillPhotos(state.generatedContent.flyers)
              }}
              onUploadCustomFlyer={(file, url) => updateState({
                customFlyerFile: file,
                customFlyerPreviewUrl: url,
                selectedFlyer: null,
                stylePicked: true,
              })}
              onClearCustomFlyer={() => updateState({
                customFlyerFile: null,
                customFlyerPreviewUrl: null,
              })}
              onSkip={() => {
                updateState({ selectedFlyer: null, stylePicked: true, customFlyerFile: null, customFlyerPreviewUrl: null })
                markStepComplete("flyer-select")
                // Route through the same logic as handleNext so carousel/image posts
                // reach the image-upload step instead of jumping straight to preview
                updateState({ step: TYPES_WITH_MEDIA.includes(state.postType ?? "") ? "image-upload" : "preview" })
              }}
            />
          )}

          {state.step === "image-upload" && (
            <StepImageUpload
              platform={state.platform}
              postType={state.postType}
              selectedFlyer={state.selectedFlyer}
              imageSuggestion={state.generatedContent?.imageSuggestion ?? ""}
              photoQuery={state.generatedContent?.photoQuery}
              hasAutoPhotos={Boolean(state.generatedContent?.flyers.some((f) => f.isAutoPhoto))}
              slideCount={state.selectedFlyer ? postedFlyers.length : 1}
              imagePreviewUrl={state.imagePreviewUrl}
              imageFiles={state.imageFiles}
              imagePreviewUrls={state.imagePreviewUrls}
              onImageSelect={(file, url) =>
                updateState({ imageFile: file, imagePreviewUrl: url })
              }
              onImageClear={() =>
                updateState({ imageFile: null, imagePreviewUrl: null })
              }
              onImagesChange={(files, urls) =>
                updateState({ imageFiles: files, imagePreviewUrls: urls })
              }
            />
          )}

          {state.step === "preview" && state.generatedContent && (
            <StepPreview
              state={{ ...state, logoPreviewUrl }}
              content={state.generatedContent}
              flyerRefs={flyerCanvasRefs}
              onUpdateCaption={(caption) => {
                if (!state.generatedContent) return
                updateState({ generatedContent: { ...state.generatedContent, caption } })
              }}
              onUpdateFlyer={(idx, updates: Partial<FlyerContent>) => {
                if (!state.generatedContent) return
                // Colour and font belong to the whole set, everything else to one picture
                const { accentColor, fontFamily } = updates
                const isSet = isSlidePost(state) || imagesEveryTweet(state)
                const shared: Partial<FlyerContent> = isSet
                  ? { ...("accentColor" in updates && { accentColor }), ...("fontFamily" in updates && { fontFamily }) }
                  : {}
                const flyers = state.generatedContent.flyers.map((f, i) => (i === idx ? { ...f, ...updates } : { ...f, ...shared }))
                updateState({ generatedContent: { ...state.generatedContent, flyers } })
              }}
              onAddFlyer={handleAddFlyer}
              onWriteFlyer={handleWriteFlyer}
              isWritingSlide={isWritingSlide}
              photosLeft={photosLeft}
              onAnotherPhoto={handleAnotherPhoto}
              onAnotherLook={handleAnotherLook}
              onAddCustomFlyer={(url) => {
                if (!state.generatedContent) return
                const newFlyer: FlyerContent = {
                  id: `f${Date.now()}`,
                  text: "",
                  customImageUrl: url,
                }
                updateState({ generatedContent: { ...state.generatedContent, flyers: [...state.generatedContent.flyers, newFlyer] } })
              }}
              onDeleteFlyer={(idx) => {
                if (!state.generatedContent) return
                const flyers = state.generatedContent.flyers.filter((_, i) => i !== idx)
                updateState({ generatedContent: { ...state.generatedContent, flyers } })
              }}
              onUpdateThreadPost={(idx, text) => {
                if (!state.generatedContent?.threadPosts) return
                const updated = [...state.generatedContent.threadPosts]
                updated[idx] = text
                updateState({ generatedContent: { ...state.generatedContent, threadPosts: updated } })
              }}
              onAddThreadPost={() => {
                if (!state.generatedContent) return
                const { threadPosts = [], flyers } = state.generatedContent
                // Flyer 3 belongs to tweet 3, so both lists always change together
                updateState({
                  generatedContent: {
                    ...state.generatedContent,
                    threadPosts: [...threadPosts, ""],
                    flyers: [...flyers, blankFlyer(flyers)],
                  },
                })
              }}
              onDeleteThreadPost={(idx) => {
                if (!state.generatedContent?.threadPosts) return
                const keep = (_: unknown, i: number) => i !== idx
                updateState({
                  generatedContent: {
                    ...state.generatedContent,
                    threadPosts: state.generatedContent.threadPosts.filter(keep),
                    flyers: state.generatedContent.flyers.filter(keep),
                  },
                })
              }}
              onRemoveImage={(idx) => updateState({
                imageFiles: state.imageFiles.filter((_, i) => i !== idx),
                imagePreviewUrls: state.imagePreviewUrls.filter((_, i) => i !== idx),
              })}
              onSetThreadImages={(threadImages) => updateState({ threadImages })}
              onSetLogo={handleSetLogo}
              onClearLogo={handleClearLogo}
              onPublishNow={getAccount(state.platform).connected ? () => send("publish") : undefined}
              isPublishing={isPublishing}
              isBusy={isSending}
              crossPost={
                <CrossPostPanel
                  platforms={otherPlatforms}
                  versions={crossPosts.versions}
                  source={crossPostSource(state, state.generatedContent)}
                  mediaCount={mediaCount}
                  isConnected={(p) => getAccount(p).connected}
                  finished={finished}
                  disabled={isSending}
                  onAdd={(platforms) => writeCrossPosts(platforms)}
                  onCopy={(p) => state.generatedContent && crossPosts.copy(p, crossPostSource(state, state.generatedContent))}
                  onRemove={crossPosts.remove}
                  onEdit={crossPosts.edit}
                />
              }
              onSchedule={handleSchedule}
              onSaveDraft={() => send("draft")}
              onDuplicate={handleDuplicate}
              onSelectVariation={handleSelectVariation}
            />
          )}
        </div>

        {/* Footer navigation — Back always visible; Continue hidden on preview */}
        <>
          <Separator />
          <div className="flex items-center justify-between px-6 py-4 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={handleBack}
              disabled={isFirstStep}
            >
              <ArrowLeft data-icon="inline-start" />
              Back
            </Button>

            {!isPreviewStep && (
              <div className="flex items-center gap-2">
              {state.step === "ai-input" && hasText && (
                <Button
                  size="sm"
                  variant={isInputChanged ? "outline" : "default"}
                  onClick={() => handleNext({ keepText: true })}
                  disabled={isGenerating}
                >
                  {isInputChanged ? "Keep the old text" : "Continue"}
                  <ArrowRight data-icon="inline-end" />
                </Button>
              )}
              <Button
                size="sm"
                variant={state.step === "ai-input" && hasText && !isInputChanged ? "outline" : "default"}
                onClick={() => handleNext()}
                disabled={!canAdvance(state) || isGenerating}
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                    Generating...
                  </>
                ) : state.step === "ai-input" ? (
                  <>
                    <Sparkles data-icon="inline-start" />
                    {hasText ? "Write it again" : "Generate with AI"}
                    {activeProvider && (
                      <span className="ml-1.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-medium capitalize">
                        {activeProvider.id}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    Continue
                    <ArrowRight data-icon="inline-end" />
                  </>
                )}
              </Button>
              </div>
            )}
          </div>
        </>
      </DialogContent>
    </Dialog>

    <ScheduleDatePicker
      open={showDatePicker}
      suggested={prefill?.scheduleFor}
      onClose={() => setShowDatePicker(false)}
      onConfirm={(date) => send("schedule", date)}
    />

    {/* AI error / quota modal */}
    <Dialog open={!!aiError} onOpenChange={(v) => !v && setAiError(null)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-primary" />
            {aiError?.toLowerCase().includes("generation") || aiError?.toLowerCase().includes("upgrade")
              ? "AI Generation Limit Reached"
              : "AI Generation Error"}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground leading-relaxed">{aiError}</p>
        {(aiError?.toLowerCase().includes("generation") || aiError?.toLowerCase().includes("upgrade")) && (
          <p className="text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
            Upgrade your plan to get more AI generations and unlock unlimited posting.
          </p>
        )}
        <div className="flex gap-2 pt-1">
          {(aiError?.toLowerCase().includes("generation") || aiError?.toLowerCase().includes("upgrade")) && (
            <Button
              size="sm"
              className="flex-1"
              onClick={() => {
                setAiError(null)
                window.location.href = "/subscription"
              }}
            >
              View Plans
            </Button>
          )}
          <Button
            size="sm"
            variant={aiError?.toLowerCase().includes("upgrade") ? "outline" : "default"}
            className="flex-1"
            onClick={() => setAiError(null)}
          >
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </FlyerBrandContext.Provider>
  )
}
