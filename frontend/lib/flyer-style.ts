import { FLYER_TEMPLATES } from "@/lib/dummy-data"
import type { FlyerMood, FlyerTemplate, GeneratedPostContent, Platform, PostType } from "@/lib/types"

// ─── Shape of the picture ─────────────────────────────────────────────────────

const PLATFORM_ASPECT: Partial<Record<Platform, Partial<Record<string, FlyerTemplate["aspectRatio"]>>>> = {
  x:         { single: "4:5", thread: "4:5", image: "4:5" },
  instagram: { single: "4:5", carousel: "4:5", story: "9:16", reel: "9:16" },
  linkedin:  { single: "1:1", text: "1:1", image: "1:1", carousel: "1:1", article: "16:9" },
}

/** The template in the shape this platform and kind of post needs. */
export const shapedFor = (template: FlyerTemplate, platform: Platform, postType: PostType | null): FlyerTemplate => {
  const shapes = PLATFORM_ASPECT[platform]
  const aspectRatio = (postType ? shapes?.[postType] : undefined) ?? shapes?.single
  return aspectRatio ? { ...template, aspectRatio } : template
}

// ─── The brand's own look ─────────────────────────────────────────────────────

export interface FlyerLook {
  id: string
  name: string
  description: string
  /** Styles that belong together. Posts rotate between them. */
  layouts: FlyerTemplate["layout"][]
}

/** Keep the ids in step with FLYER_LOOKS in backend/src/services/brandLook.service.js */
export const FLYER_LOOKS: FlyerLook[] = [
  { id: "glass",   name: "Glass and glow",    description: "Frosted panels and soft light, like a modern app", layouts: ["glass", "aura", "gradient-text"] },
  { id: "soft",    name: "Soft and friendly", description: "Raised, rounded shapes and warm layers",            layouts: ["soft", "bento", "cutout", "scrap"] },
  { id: "clean",   name: "Clean and minimal", description: "Space, order and one dot of colour",                layouts: ["minimal", "swiss", "bento", "editorial"] },
  { id: "elegant", name: "Elegant",           description: "Fine lines, arches and serif headlines",            layouts: ["luxe", "editorial", "dramatic", "minimal"] },
  { id: "bold",    name: "Bold and loud",     description: "Stickers, geometric tiles and big type",            layouts: ["pop", "bauhaus", "retro", "impact", "color-pop"] },
  { id: "tech",    name: "Dark and technical", description: "Fine grids and sharp corners on dark pages",       layouts: ["grid", "neon", "aura", "impact"] },
]

export const lookFor = (id?: string) => FLYER_LOOKS.find((look) => look.id === id)

export const stylesIn = (look: FlyerLook) =>
  look.layouts.flatMap((layout) => FLYER_TEMPLATES.find((t) => t.layout === layout) ?? [])

/** Any design can be the brand's only one, except the one made for stories alone. */
export const PINNABLE = FLYER_TEMPLATES.filter((t) => t.layout !== "story")

export const pinnedStyle = (id?: string) => PINNABLE.find((t) => t.id === id)

// ─── Picking a style ──────────────────────────────────────────────────────────

/** Styles that suit a kind of post, whatever the brand feels like. */
const SUITS_KIND: Record<string, FlyerTemplate["layout"][]> = {
  "educate": ["swiss", "aura", "bento", "soft"],
  "fact": ["pop", "aura", "minimal", "grid"],
  "myth-busting": ["aura", "swiss"],
  "mistakes": ["swiss", "impact"],
  "checklist": ["swiss", "cutout", "soft", "bento"],
  "faq": ["aura", "cutout", "glass"],
  "comparison": ["swiss", "pop", "bento", "grid"],
  "problem-solution": ["aura", "impact"],
  "relatable-story": ["cutout", "scrap", "editorial", "dramatic"],
  "conversation": ["pop", "cutout", "bauhaus", "retro"],
  "behind-the-scenes": ["scrap", "editorial", "luxe", "cutout"],
  "direct-offer": ["pop", "color-pop", "impact", "glass", "neon", "retro"],
}

/** Designed as whole sets, so they are worth the most on a post with several pictures. */
const SET_STYLES: FlyerTemplate["layout"][] = ["aura", "luxe", "cutout", "swiss", "pop", "glass", "soft", "minimal", "bento", "grid", "retro", "neon", "scrap", "bauhaus"]

/** The words can sit above or below the photo, which gives each of these two covers. */
export const canFlip = (template: FlyerTemplate) => SET_STYLES.includes(template.layout)

/**
 * How far a style steps back after it was used, newest first. Long enough for
 * every style in a brand's look to get its turn.
 */
const USED_LATELY = [5, 4, 3, 2, 1]

export interface StyleRequest {
  mood?: FlyerMood
  kind?: string
  postType: PostType | null
  /** Template ids used lately, newest first */
  recent?: string[]
  /** The look saved for the brand. Its styles always come first. */
  look?: string
  /** The one template the brand always uses */
  pin?: string
}

/**
 * Every style, best match first. How the post should feel matters most. A style
 * used on the last posts steps back, so a feed does not become one template.
 */
export function rankStyles({ mood, kind, postType, recent = [], look, pin }: StyleRequest): FlyerTemplate[] {
  const isTall = postType === "story"
  const isSet = postType === "carousel" || postType === "thread"
  const family = lookFor(look)?.layouts ?? []
  const only = pinnedStyle(pin)?.id
  const score = (t: FlyerTemplate) => {
    if (t.id === only) return 100
    let points = 0
    // More than everything below together, so a brand never leaves its own look by accident
    if (family.includes(t.layout)) points += 20
    if (mood) points += [4, 2.5][t.moods.indexOf(mood)] ?? 0
    if (kind && SUITS_KIND[kind]?.includes(t.layout)) points += 1
    if (SET_STYLES.includes(t.layout)) points += isSet ? 1.5 : 0.5
    // Made for the story format, and out of place anywhere else
    if (t.layout === "story") points += isTall ? 5 : -10
    points -= USED_LATELY[recent.indexOf(t.id)] ?? 0
    return points
  }
  return FLYER_TEMPLATES
    .map((template, order) => ({ template, order, points: score(template) }))
    .sort((a, b) => b.points - a.points || a.order - b.order)
    .map(({ template }) => template)
}

/** A text post on LinkedIn stays text. Everything else gets a picture. */
export const wantsFlyer = (postType: PostType | null) => postType !== null && postType !== "text"

export const pickStyle = (platform: Platform, postType: PostType | null, content: Pick<GeneratedPostContent, "mood" | "strategy">, brand: Pick<StyleRequest, "look" | "pin"> = {}) => {
  if (!wantsFlyer(postType)) return null
  const [best] = rankStyles({ mood: content.mood, kind: content.strategy?.id, postType, ...brand, recent: recentStyles() })
  return shapedFor(withNextSide(best, brand.pin), platform, postType)
}

// ─── What was used lately ─────────────────────────────────────────────────────

const RECENT_KEY = "pf_recent_styles"
const SIDES_KEY = "pf_style_sides"

const lastSides = (): Record<string, boolean> => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SIDES_KEY) ?? "{}")
    return saved && typeof saved === "object" ? saved as Record<string, boolean> : {}
  } catch {
    return {}
  }
}

/**
 * The other arrangement from the last time this style was posted. A brand that
 * asked for one design gets the same one every time.
 */
export const withNextSide = (template: FlyerTemplate, pin?: string): FlyerTemplate =>
  canFlip(template) && template.id !== pin ? { ...template, flipped: lastSides()[template.id] === false } : template

export const recentStyles = (): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export const rememberStyle = ({ id, flipped = false }: FlyerTemplate) => {
  try {
    localStorage.setItem(SIDES_KEY, JSON.stringify({ ...lastSides(), [id]: flipped }))
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentStyles().filter((r) => r !== id)].slice(0, USED_LATELY.length)))
  } catch { /* private browsing: styles may repeat, nothing breaks */ }
}
