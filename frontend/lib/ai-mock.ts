/**
 * AI generation bridge — calls the PostFlow backend (DeepSeek).
 * A failure is always passed on. Sample text shown as an AI answer could be published.
 */

import { generateApi } from "@/lib/api/generate"
import { addHashtags } from "@/lib/hashtags"
import { withLooks } from "@/lib/slide-designs"
import { PLATFORM_CONFIG } from "@/lib/types"
import type {
  PostWizardState,
  FlyerMood,
  GeneratedPostContent,
  FlyerContent,
  ContentIdeasInput,
  ContentIdea,
  ReplyComposerInput,
  GeneratedReply,
  EngageComposerInput,
  GeneratedEngagement,
  ContentIdeaType,
  MarketingStrategyInput,
  MarketingStrategy,
  AIProviderID,
  PostIdea,
  PostIdeasInput,
  ContentTone,
  Platform,
  SlideDesign,
} from "@/lib/types"

// ─── Helpers ─────────────────────────────────────────────────────────────────

type AnyObj = Record<string, unknown>

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

/** The opening sentence, for a flyer headline when the AI wrote none. */
function firstSentence(text: string): string {
  const sentence = text.trim().split(/(?<=[.!?])\s|\n/)[0]
  return sentence.length <= 80 ? sentence : `${sentence.slice(0, 80).replace(/\s+\S*$/, "")}…`
}

function strArr(v: unknown): string[] {
  return arr(v).filter((x): x is string => typeof x === "string")
}

function normalizePlatform(v: unknown, fallback: Platform): Platform {
  const value = str(v).trim().toLowerCase()
  if (value === "x" || value === "twitter") return "x"
  if (value === "linkedin") return "linkedin"
  if (value === "instagram" || value === "ig") return "instagram"
  return fallback
}

function normalizePostType(v: unknown, platform: Platform): PostIdea["postType"] {
  const value = str(v).trim().toLowerCase()
  if (value === "thread") return "thread"
  if (value === "story") return "story"
  if (value === "carousel") return "carousel"
  if (value === "text") return "text"
  if (value === "image") return "image"
  if (platform === "x") return "single"
  if (platform === "linkedin") return "text"
  return "single"
}

function normalizeDifficulty(v: unknown): PostIdea["difficulty"] {
  const value = str(v).trim().toLowerCase()
  if (value === "easy" || value === "medium" || value === "hard") return value
  return undefined
}

function normalizeContentIdeaType(v: unknown, fallback: ContentIdeaType): ContentIdeaType {
  const value = str(v).trim().toLowerCase()
  if (value === "tutorial" || value === "educational") return "educational"
  if (value === "reaction") return "trending"
  if (value === "day-in-the-life") return "storytelling"
  if (value === "bts" || value === "behind the scenes" || value === "behind-the-scenes") return "behind-the-scenes"
  if (
    value === "skit" ||
    value === "comedy" ||
    value === "non-verbal" ||
    value === "verbal" ||
    value === "promotional" ||
    value === "testimonial" ||
    value === "trending" ||
    value === "storytelling"
  ) return value as ContentIdeaType
  return fallback
}

// ─── Post Content ─────────────────────────────────────────────────────────────

export async function generatePostContent(
  state: PostWizardState,
  _provider: AIProviderID | null = null
): Promise<GeneratedPostContent> {
  const res = await generateApi.post({
    platform: state.platform,
    topic: state.aiInput.topic,
    postType: state.postType ?? "single",
    format: state.postType ?? undefined,
    useBrandVoice: state.aiInput.useBrandVoice,
    tone: state.aiInput.tone,
    tonePicked: state.aiInput.tonePicked ?? false,
    strategyId: state.aiInput.strategyId,
    additionalContext: state.aiInput.additionalContext || undefined,
    mediaDescription: state.imageFile ? "The user has uploaded their own image for this post" : undefined,
  })

  // The API client returns the full envelope: { success, message, data: { posts } }
  const rawData = res as AnyObj
  const innerData = rawData?.data as AnyObj | undefined
  const postsArray = arr(innerData?.posts ?? rawData?.posts)

  const charLimit = PLATFORM_CONFIG[state.platform].charLimit

  // Build a GeneratedPostContent from a single raw post object
  const buildContent = (raw: AnyObj, idx: number): Omit<GeneratedPostContent, "variations"> => {
    // Casing is a design decision, so each flyer template applies its own.
    const flyerHeadline = str(raw.flyerHeadline, state.aiInput.topic)
    const flyerSubtext  = str(raw.flyerSubtext, "")
    const slides = arr(raw.slides).map((s) => {
      const slide = (s ?? {}) as AnyObj
      // The server has already checked that every part of the design is there
      return { text: str(slide.headline), subtext: str(slide.text), design: (slide.design ?? undefined) as SlideDesign | undefined, photoQuery: str(slide.photo) || undefined }
    })
    const design = (raw.flyerDesign ?? undefined) as SlideDesign | undefined

    // The topic is often left empty, so go by what the AI pictured for this post. Empty hides the tip
    const photoIdea = str(raw.photoQuery)
    const imageSuggestion = str(raw.suggestedMediaAlt) || (photoIdea && `A real, well lit photo of: ${photoIdea}`)
    if (state.platform === "x" && state.postType === "thread") {
      const threadPosts = [str(raw.content), ...strArr(raw.threadParts)]
      const last = threadPosts.length - 1
      threadPosts[last] = addHashtags(threadPosts[last], strArr(raw.hashtags), charLimit)
      return {
        caption: str(raw.content, state.aiInput.topic),
        // One per tweet, in order. A tweet the AI wrote no slide for uses its own opening words
        flyers: threadPosts.map((tweet, i) => ({
          id: `f${idx}-${i + 1}`,
          ...(i === 0
            ? { text: flyerHeadline, subtext: flyerSubtext }
            // The list starts at tweet 2, because tweet 1 uses the main flyer text
            : slides[i - 1]?.text ? slides[i - 1] : { text: firstSentence(tweet), design: slides[i - 1]?.design }),
        })),
        imageSuggestion,
        hashtags: strArr(raw.hashtags),
        threadPosts,
      }
    }
    if (state.platform === "instagram") {
      const caption = str(raw.caption ?? raw.content, state.aiInput.topic)
      const cta = str(raw.callToAction)
      const cover = { text: flyerHeadline, subtext: flyerSubtext || cta, design }
      const flyers: FlyerContent[] = (state.postType === "carousel" && slides.length ? slides : [cover])
        .map((slide, i) => ({ id: `f${idx}-${i + 1}`, ...slide }))
      return {
        caption: addHashtags(caption, strArr(raw.hashtags), charLimit),
        flyers,
        imageSuggestion,
        hashtags: strArr(raw.hashtags),
      }
    }
    if (state.platform === "linkedin") {
      const content = str(raw.content, state.aiInput.topic)
      return {
        caption: addHashtags(content, strArr(raw.hashtags), charLimit),
        flyers: [{ id: `f${idx}-1`, text: flyerHeadline, subtext: flyerSubtext || str(raw.callToAction), design }],
        imageSuggestion,
        hashtags: strArr(raw.hashtags),
      }
    }
    // X single (fallback)
    return {
      caption: addHashtags(str(raw.content, state.aiInput.topic), strArr(raw.hashtags), charLimit),
      flyers: [{ id: `f${idx}-1`, text: flyerHeadline, subtext: flyerSubtext, design }],
      imageSuggestion,
      hashtags: strArr(raw.hashtags),
    }
  }

  const buildVariation = (raw: AnyObj, idx: number) => {
    const content = buildContent(raw, idx)
    const strategy = raw.strategy as GeneratedPostContent["strategy"]
    const photoQuery = str(raw.photoQuery).trim().slice(0, 100)
    // Without this the flyer prints its template's sample label, such as "Leadership"
    const categoryLabel = str(raw.flyerTag).trim().slice(0, 24) || strategy?.tag
    return {
      ...content,
      // The photo of the whole post goes on the first picture
      flyers: withLooks(content.flyers).map((f, i) => ({ ...f, categoryLabel, photoQuery: i ? f.photoQuery : photoQuery || undefined })),
      mood: (str(raw.flyerMood) || undefined) as FlyerMood | undefined,
      photoQuery: photoQuery || state.aiInput.topic.slice(0, 100),
      variationId: `v${idx + 1}`,
      strategy,
    }
  }

  const variations = postsArray.map((p, i) => buildVariation((p ?? {}) as AnyObj, i))
  const result: GeneratedPostContent = {
    ...variations[0],
    variations,
  }
  console.log("[GENERATE] variations count:", variations.length, "| first caption:", result.caption?.slice(0, 80))
  return result
}

// ─── One more slide ───────────────────────────────────────────────────────────

/** Written to follow from the post and to say something none of its slides say yet */
export async function generateSlide(state: Pick<PostWizardState, "aiInput" | "generatedContent">): Promise<Pick<FlyerContent, "text" | "subtext" | "design" | "photoQuery">> {
  const { data } = await generateApi.slide({
    topic: state.aiInput.topic,
    caption: state.generatedContent?.caption,
    slides: (state.generatedContent?.flyers ?? []).map((f) => [f.text, f.subtext, ...(f.design?.items ?? [])].filter(Boolean).join(". ")),
    useBrandVoice: state.aiInput.useBrandVoice,
  })
  const slide = (data.slide ?? {}) as AnyObj
  return { text: str(slide.headline), subtext: str(slide.text), design: slide.design as SlideDesign, photoQuery: str(slide.photo) || undefined }
}

// ─── Image Suggestion ─────────────────────────────────────────────────────────

export async function generateImageSuggestion(
  _caption: string,
  _flyerStyle: string,
  _provider: AIProviderID | null = null
): Promise<string> {
  const suggestions = [
    "Upload a high-energy action shot of a person confidently working at their desk",
    "Upload an image of modern tech gadgets arranged on a clean flat lay",
    "Upload a warm, natural-light portrait of a person smiling directly at the camera",
    "Upload a minimalist product shot on a white or neutral background",
    "Upload a dynamic outdoor lifestyle image with natural textures in the background",
  ]
  return suggestions[Math.floor(Math.random() * suggestions.length)]
}

// ─── Replies ──────────────────────────────────────────────────────────────────

export async function generateReplies(
  input: ReplyComposerInput,
  _provider: AIProviderID | null = null
): Promise<GeneratedReply[]> {
  // A failure is passed on. Sample text here could be posted to a stranger as if the AI wrote it.
  const res = await generateApi.reply({
    originalPost: input.originalPost,
    platform: input.platform,
    replyIntent: input.tone,
    useBrandVoice: input.useBrandVoice,
    topComments: input.topComments,
  })
  const replies = arr(res.data.replies).map((r, i) => {
    const obj = (r ?? {}) as AnyObj
    const text = str(obj.text ?? obj.reply ?? obj.content, "")
    return {
      id: `reply-${i + 1}`,
      text,
      tone: (str(obj.tone) || input.tone) as ContentTone,
      characterCount: text.length,
    }
  }).filter((r) => r.text)
  if (!replies.length) throw new Error("The AI returned no replies")
  return replies
}

// ─── Engagements ──────────────────────────────────────────────────────────────

export async function generateEngagements(
  input: EngageComposerInput,
  _provider: AIProviderID | null = null
): Promise<GeneratedEngagement[]> {
  const res = await generateApi.engagements({
    platform: input.platform,
    topic: input.topic,
    tone: input.tone,
    engagementType: input.engagementType,
    count: input.count ?? 4,
  })
  const items = arr(res.data.engagements).map((item, i) => {
    const obj = (item ?? {}) as AnyObj
    return {
      id: `eng-${i}`,
      text: str(obj.text),
      type: str(obj.type, input.engagementType ?? 'comment') as GeneratedEngagement['type'],
      characterCount: str(obj.text).length,
    }
  }).filter((item) => item.text)
  if (!items.length) throw new Error("The AI returned no comments")
  return items
}

// ─── Content Ideas ────────────────────────────────────────────────────────────

export async function generateContentIdeas(
  input: ContentIdeasInput,
  _provider: AIProviderID | null = null
): Promise<ContentIdea[]> {
  const res = await generateApi.contentIdeas({
    count: input.count * input.contentTypes.length || input.count,
    platforms: input.platforms,
    goals: input.topic,
    useBrandVoice: input.useBrandVoice,
  })
  const topic = input.topic || "your niche"
  return arr(res.data.ideas).map((idea, i) => {
    const obj = (idea ?? {}) as AnyObj
    const platform = normalizePlatform(obj.platform, input.platforms[0] ?? "instagram")
    const fallbackType = input.contentTypes[i % input.contentTypes.length] || "educational"
    const format = str(obj.format)
    const hook = str(obj.hook)
    const whyItWorks = str(obj.whyItWorks)
    const description = str(obj.description ?? obj.hook, "")
    return {
      id: `gen-idea-${i}`,
      type: normalizeContentIdeaType(obj.format ?? obj.type, fallbackType),
      title: str(obj.title, `Content Idea ${i + 1}`),
      description,
      format,
      hook,
      whyItWorks,
      difficulty: normalizeDifficulty(obj.difficulty),
      trendingTags: strArr(obj.trendingTags).map((tag) => (tag.startsWith("#") ? tag : `#${tag}`)),
      suggestedCaption: hook,
      platforms: [platform],
      estimatedDuration: "30–60 seconds",
      callToAction: "Save for later",
      videoPrompt: str(obj.videoPrompt, `Cinematic ${format || "short-form"} video about ${topic}`),
    }
  })
}

// ─── Marketing Strategy ───────────────────────────────────────────────────────

export async function generateMarketingStrategy(
  input: MarketingStrategyInput,
  _provider: AIProviderID | null = null
): Promise<MarketingStrategy> {
  const res = await generateApi.strategy({
    goals: input.goals.join(", "),
    budget: input.budget,
    platforms: input.platforms,
    useBrandVoice: input.useBrandVoice,
    timeline: input.timeline,
    businessStage: input.businessStage,
    additionalContext: input.additionalContext,
  })
  const s = (res.data.strategy ?? {}) as AnyObj
  const timelineLabel =
    input.timeline === "1-month"
      ? "30 days"
      : input.timeline === "3-months"
        ? "90 days"
        : input.timeline === "6-months"
          ? "6 months"
          : "1 year"

  return {
    id: `strategy-${Date.now()}`,
    overview: str(
      s.overview ?? s.summary ?? s.executiveSummary,
      "Your personalised marketing strategy is ready."
    ),
    contentPillars: arr(s.contentPillars).map((p) => {
      const obj = (p ?? {}) as AnyObj
      const exampleTopics = strArr(obj.exampleTopics)
      return {
        name: str(obj.name ?? obj.pillar, "Content Pillar"),
        description: str(obj.description ?? obj.rationale, ""),
        exampleFormats: strArr(obj.exampleFormats).length > 0 ? strArr(obj.exampleFormats) : exampleTopics,
        postingFrequency: str(
          obj.postingFrequency ??
            ((s.postingSchedule as AnyObj)?.[input.platforms[0] ?? "x"] as AnyObj)?.frequency ??
            `Planned across ${timelineLabel}`,
          "2–3× per week"
        ),
      }
    }),
    growthTactics: arr(s.growthTactics).map((t) => {
      const obj = (t ?? {}) as AnyObj
      const steps = strArr(obj.steps)
      const expectedOutcome = str(obj.expectedOutcome)
      const details = [steps.length ? `Steps: ${steps.join(" | ")}` : "", expectedOutcome ? `Outcome: ${expectedOutcome}` : ""]
        .filter(Boolean)
        .join("\n\n")
      return {
        title: str(obj.title ?? obj.tactic, "Growth Tactic"),
        description: str(obj.description, details),
        effort: (str(obj.effort) || "medium") as "low" | "medium" | "high",
        impact: (str(obj.impact) || "medium") as "low" | "medium" | "high",
      }
    }),
    toolRecommendations: arr(s.toolRecommendations ?? s.tools).map((t) => {
      const obj = (t ?? {}) as AnyObj
      return {
        name: str(obj.name ?? obj.tool, "Tool"),
        category: str(obj.category ?? obj.purpose, ""),
        description: str(obj.description ?? obj.purpose, ""),
        pricing: str(obj.pricing ?? obj.cost, ""),
      }
    }),
    kpis: arr(s.kpis).map((k) => {
      const obj = (k ?? {}) as AnyObj
      const targetParts = [
        obj.target,
        obj.target30d ? `30d: ${obj.target30d}` : "",
        obj.target60d ? `60d: ${obj.target60d}` : "",
        obj.target90d ? `90d: ${obj.target90d}` : "",
      ].filter(Boolean)
      return {
        metric: str(obj.metric, "KPI"),
        target: str(targetParts.join(" | "), ""),
        timeframe: str(obj.timeframe, timelineLabel),
        howToMeasure: str(
          obj.howToMeasure,
          "Track progress in your platform analytics and compare against these milestone targets."
        ),
      }
    }),
    roadmap:
      arr(s.roadmap ?? s.phases).length > 0
        ? arr(s.roadmap ?? s.phases).map((r) => {
            const obj = (r ?? {}) as AnyObj
            return {
              phase: str(obj.phase ?? obj.title, "Phase"),
              timeframe: str(obj.timeframe, ""),
              focus: str(obj.focus ?? obj.description, ""),
              actions: strArr(obj.actions),
            }
          })
        : [
            {
              phase: "Phase 1 - Foundation",
              timeframe: "Days 1-30",
              focus: "Profile setup, first content system, and initial visibility",
              actions: strArr(s.quickWins),
            },
            {
              phase: "Phase 2 - Traction",
              timeframe: "Days 31-60",
              focus: "Double down on winning content pillars and repeatable engagement",
              actions: arr(s.growthTactics)
                .slice(0, 3)
                .map((t) => str((t as AnyObj).tactic ?? (t as AnyObj).title))
                .filter(Boolean),
            },
            {
              phase: "Phase 3 - Scale",
              timeframe: "Days 61-90",
              focus: "Partnerships, optimization, and stronger conversion from profile visits",
              actions: arr(s.growthTactics)
                .slice(3)
                .map((t) => str((t as AnyObj).tactic ?? (t as AnyObj).title))
                .filter(Boolean),
            },
          ],
    generatedAt: new Date(),
  }
}

// ─── Post Ideas ───────────────────────────────────────────────────────────────

export async function generatePostIdeas(
  input: PostIdeasInput,
  _provider: AIProviderID | null = null
): Promise<PostIdea[]> {
  // One question per platform, or only the first one would get any ideas
  const answers = await Promise.all(input.platforms.map((platform) => generateApi.postIdeas({
    platform,
    topic: input.topic,
    count: input.count,
    tone: input.tone,
    postType: input.postType,
    useBrandVoice: input.useBrandVoice,
  })))
  return answers.flatMap((res) => arr(res.data.ideas)).map((idea, i) => {
    const obj = (idea ?? {}) as AnyObj
    const platform = normalizePlatform(obj.platform, input.platforms[0] ?? "instagram")
    const hook = str(obj.hook)
    const description = str(obj.description ?? obj.caption ?? obj.content ?? obj.contentBrief, "")
    const whyItWorks = str(obj.whyItWorks ?? obj.angle)
    const format = str(obj.format)

    return {
      // By its words, not its place, or a saved idea would mark whichever comes next in that spot
      id: `post-idea-${platform}-${str(obj.title, String(i)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60)}`,
      platform,
      postType: normalizePostType(obj.postType ?? obj.format, platform),
      title: str(obj.title, `Post Idea ${i + 1}`),
      caption: [hook, description].filter(Boolean).join("\n\n"),
      hashtags: strArr(obj.hashtags ?? obj.trendingTags).map((tag) =>
        tag.startsWith("#") ? tag : `#${tag}`
      ),
      tone: (str(obj.tone) || input.tone) as ContentTone,
      format,
      hook,
      whyItWorks,
      difficulty: normalizeDifficulty(obj.difficulty),
      imagePrompt: str(obj.imagePrompt, whyItWorks),
      saved: false,
    }
  })
}

// ─── Video Prompt ─────────────────────────────────────────────────────────────

export async function generateVideoPrompt(
  idea: ContentIdea,
  _provider: AIProviderID | null = null
): Promise<string> {
  if (idea.videoPrompt) return idea.videoPrompt
  return `Cinematic close-up of hands typing on a laptop in a modern coworking space, warm golden-hour light streaming through floor-to-ceiling windows. Quick cuts between team collaboration moments. Text overlay: '${idea.title}'. Aspect ratio 9:16.`
}

// ─── Brand Voice Analyzer ─────────────────────────────────────────────────────

export async function analyzeBrandVoice(
  input: {
    brandName?: string
    industry?: string
    targetAudience?: string
    keyMessages?: string[]
    tone?: string[]
    competitors?: string[]
    description?: string
    tagline?: string
    styleNotes?: string
  },
  _provider: AIProviderID | null = null
) {
  const res = await generateApi.brandVoice({
    brandName: input.brandName,
    industry: input.industry,
    tagline: input.tagline,
    targetAudience: input.targetAudience,
    brandValues: (input.keyMessages ?? []).join(", "),
    toneKeywords: input.tone,
    competitors: input.competitors,
    sampleContent: input.description || input.tagline || input.brandName,
    styleNotes: input.styleNotes,
  })
  const brandVoice = (res.data.brandVoice ?? {}) as AnyObj
  const profile = ((brandVoice.voiceProfile ?? {}) as AnyObj)
  const signaturePhrases = strArr(profile.signaturePhrases)
  const contentPillars = strArr(profile.contentPillars)
  const personalityAdjectives = strArr(profile.personalityAdjectives)
  const languageToUse = strArr(profile.languageToUse)
  const languageToAvoid = strArr(profile.languageToAvoid)

  return {
    brandName: str(brandVoice.brandName ?? input.brandName),
    industry: str(brandVoice.industry ?? input.industry),
    targetAudience: str(brandVoice.targetAudience ?? profile.targetAudienceSummary ?? input.targetAudience),
    tagline: str(brandVoice.tagline ?? profile.taglineSuggestion ?? input.tagline),
    description: str(brandVoice.sampleContent ?? profile.aboutBrandSummary ?? input.description),
    suggestedTones: strArr(brandVoice.toneKeywords).length > 0 ? strArr(brandVoice.toneKeywords) : strArr(profile.recommendedToneKeywords ?? profile.personalityAdjectives),
    suggestedMessages: strArr(profile.keyMessages).length > 0 ? strArr(profile.keyMessages) : (signaturePhrases.length > 0 ? signaturePhrases : contentPillars),
    styleNotes: str(brandVoice.styleNotes ?? profile.styleNotes ?? profile.toneGuidelines),
    personalityAdjectives,
    languageToUse,
    languageToAvoid,
    contentPillars,
    emojiGuideline: str(profile.emojiGuideline),
    hashtagStrategy: str(profile.hashtagStrategy),
    platformNotes: (profile.platformNotes ?? {}) as Record<string, string>,
  }
}
