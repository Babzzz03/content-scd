import { del, get, post, put } from "./client"
import { logoColor } from "@/lib/logo"
import type { BrandVoice, BrandVoiceSummary, ContentTone } from "@/lib/types"

interface ApiBrandVoice {
  _id: string
  websiteUrl?: string
  brandName?: string
  industry?: string
  tagline?: string
  targetAudience?: string
  brandValues?: string
  toneKeywords?: string[]
  competitorBrands?: string[]
  sampleContent?: string
  styleNotes?: string
  logoUrl?: string
  brandColor?: string
  flyerLook?: string
  flyerFont?: string
  flyerPin?: string
  voiceProfile?: {
    taglineSuggestion?: string
    aboutBrandSummary?: string
    targetAudienceSummary?: string
    recommendedToneKeywords?: string[]
    keyMessages?: string[]
    styleNotes?: string
    personalityAdjectives?: string[]
    toneGuidelines?: string
    languageToUse?: string[]
    languageToAvoid?: string[]
    emojiGuideline?: string
    hashtagStrategy?: string
    contentPillars?: string[]
    signaturePhrases?: string[]
    platformNotes?: {
      x?: string
      linkedin?: string
      instagram?: string
    }
  }
  createdAt?: string
  updatedAt?: string
}

/** Unsaved suggestions read from a website. `inferred` names the AI's guesses. */
export interface WebsiteBrandDraft {
  brand: Partial<BrandVoice>
  inferred: (keyof BrandVoice)[]
  /** Colours found on the site, for the user to choose from */
  colors: string[]
}

const VALID_TONES: ContentTone[] = [
  "professional",
  "casual",
  "humorous",
  "educational",
  "inspirational",
  "promotional",
  "bold",
  "empathetic",
]

function normalizeTones(values: string[] | undefined): ContentTone[] {
  return (values ?? []).filter((value): value is ContentTone =>
    VALID_TONES.includes(value as ContentTone)
  )
}

export function createEmptyBrandVoice(): BrandVoice {
  const now = new Date()
  return {
    id: "",
    brandName: "",
    industry: "",
    tagline: "",
    description: "",
    targetAudience: "",
    tone: [],
    keyMessages: [],
    competitors: [],
    styleNotes: "",
    primaryColor: "",
    logoUrl: "",
    flyerLook: "",
    flyerFont: "",
    flyerPin: "",
    createdAt: now,
    updatedAt: now,
  }
}

function mapApiBrandVoice(doc: ApiBrandVoice): BrandVoice {
  return {
    id: doc._id,
    websiteUrl: doc.websiteUrl ?? "",
    brandName: doc.brandName ?? "",
    industry: doc.industry ?? "",
    tagline: doc.tagline ?? doc.voiceProfile?.taglineSuggestion ?? "",
    description: doc.sampleContent ?? doc.voiceProfile?.aboutBrandSummary ?? "",
    targetAudience: doc.targetAudience ?? doc.voiceProfile?.targetAudienceSummary ?? "",
    tone: normalizeTones(
      (doc.toneKeywords && doc.toneKeywords.length > 0)
        ? doc.toneKeywords
        : doc.voiceProfile?.recommendedToneKeywords
    ),
    keyMessages:
      doc.brandValues
        ? doc.brandValues.split("\n").map((line) => line.trim()).filter(Boolean)
        : (doc.voiceProfile?.keyMessages ?? doc.voiceProfile?.signaturePhrases ?? doc.voiceProfile?.contentPillars ?? []),
    competitors: doc.competitorBrands ?? [],
    styleNotes: doc.styleNotes ?? doc.voiceProfile?.styleNotes ?? doc.voiceProfile?.toneGuidelines ?? "",
    personalityAdjectives: doc.voiceProfile?.personalityAdjectives ?? [],
    languageToUse: doc.voiceProfile?.languageToUse ?? [],
    languageToAvoid: doc.voiceProfile?.languageToAvoid ?? [],
    contentPillars: doc.voiceProfile?.contentPillars ?? [],
    emojiGuideline: doc.voiceProfile?.emojiGuideline ?? "",
    hashtagStrategy: doc.voiceProfile?.hashtagStrategy ?? "",
    platformNotes: doc.voiceProfile?.platformNotes ?? {},
    primaryColor: doc.brandColor ?? "",
    logoUrl: doc.logoUrl ?? "",
    flyerLook: doc.flyerLook ?? "",
    flyerFont: doc.flyerFont ?? "",
    flyerPin: doc.flyerPin ?? "",
    createdAt: doc.createdAt ? new Date(doc.createdAt) : new Date(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt) : new Date(),
  }
}

function toApiPayload(brand: Partial<BrandVoice>) {
  return {
    websiteUrl: brand.websiteUrl ?? "",
    brandName: brand.brandName ?? "",
    industry: brand.industry ?? "",
    tagline: brand.tagline ?? "",
    targetAudience: brand.targetAudience ?? "",
    brandValues: (brand.keyMessages ?? []).join("\n"),
    toneKeywords: brand.tone ?? [],
    competitorBrands: brand.competitors ?? [],
    sampleContent: brand.description ?? "",
    styleNotes: brand.styleNotes ?? "",
    brandColor: brand.primaryColor ?? "",
    logoUrl: brand.logoUrl ?? "",
    flyerLook: brand.flyerLook ?? "",
    flyerFont: brand.flyerFont ?? "",
    flyerPin: brand.flyerPin ?? "",
    voiceProfile: {
      personalityAdjectives: brand.personalityAdjectives ?? [],
      languageToUse: brand.languageToUse ?? [],
      languageToAvoid: brand.languageToAvoid ?? [],
      contentPillars: brand.contentPillars ?? [],
      emojiGuideline: brand.emojiGuideline ?? "",
      hashtagStrategy: brand.hashtagStrategy ?? "",
      platformNotes: brand.platformNotes ?? {},
      // Left out unless a new analysis set them, so saving never clears them
      toneGuidelines: brand.toneGuidelines,
      signaturePhrases: brand.signaturePhrases,
    },
  }
}

/** The voice in use, and all of them to switch between. */
export interface BrandVoices {
  active: BrandVoice | null
  voices: BrandVoiceSummary[]
}

interface ApiOverview {
  data: { brandVoice: ApiBrandVoice | null; brandVoices: ApiBrandVoice[] }
}

const toBrandVoices = ({ data }: ApiOverview): BrandVoices => ({
  active: data.brandVoice && mapApiBrandVoice(data.brandVoice),
  voices: data.brandVoices.map(({ _id, brandName = "", industry = "" }) => ({ id: _id, brandName, industry })),
})

export const brandVoiceApi = {
  list: async () => toBrandVoices(await get<ApiOverview>("/brand-voice")),

  switchTo: async (id: string) => toBrandVoices(await put<ApiOverview>(`/brand-voice/${id}/active`)),

  remove: async (id: string) => toBrandVoices(await del<ApiOverview>(`/brand-voice/${id}`)),

  /** A brand without an id is added as a new one, and switched to. */
  save: async (brand: Partial<BrandVoice>) => {
    const target = brand.id ? { id: brand.id } : { isNew: true }
    const res = await put<{ data: { brandVoice: ApiBrandVoice } }>("/brand-voice", { ...toApiPayload(brand), ...target })
    return mapApiBrandVoice(res.data.brandVoice)
  },

  /** Sends only this one field, so nothing else in the brand is touched. */
  pinFlyer: async (id: string, flyerPin: string) => {
    await put("/brand-voice", { id, flyerPin })
  },

  /** Draft a brand voice from a website. Nothing is saved until save() is called. */
  fromWebsite: async (url: string): Promise<WebsiteBrandDraft> => {
    const res = await post<{
      data: {
        url: string
        brand: Partial<BrandVoice> & { inferred?: (keyof BrandVoice)[] }
        look?: { logo: string | null; main: string | null; colors: string[]; look?: string; font?: string }
      }
    }>("/generate/brand-voice/website", { url })
    const { inferred = [], ...brand } = res.data.brand
    const { logo = null, main = null, colors = [], look = "", font = "" } = res.data.look ?? {}
    const fromLogo = logo ? await logoColor(logo).catch(() => null) : null
    const options = [...new Set([fromLogo, ...colors].filter((c): c is string => !!c))]
    return {
      brand: { ...brand, websiteUrl: res.data.url, logoUrl: logo ?? "", primaryColor: fromLogo ?? main ?? "",
        // How the site is designed says more than the kind of business it is
        flyerLook: look || brand.flyerLook || "", flyerFont: font },
      inferred,
      colors: options.slice(0, 6),
    }
  },
}
