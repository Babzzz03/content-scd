import type { FlyerContent, PostWizardState } from "@/lib/types"

// ─── Which flyers get posted ──────────────────────────────────────────────────
// The preview, the checks and the upload all ask here, so what the user sees is
// what goes out.

/** Instagram and our upload both stop at ten pictures. */
export const MAX_SLIDES = 10

type SlideState = Pick<PostWizardState, "platform" | "postType" | "generatedContent" | "threadImages">

export const isSlidePost = (state: SlideState) => state.platform === "instagram" && state.postType === "carousel"

/** Every tweet needs its own picture, or X would put them all on the first one. */
export const canImageEveryTweet = ({ postType, generatedContent }: SlideState) => {
  const tweets = generatedContent?.threadPosts?.length ?? 0
  return postType === "thread" && tweets > 1 && tweets <= MAX_SLIDES && (generatedContent?.flyers.length ?? 0) >= tweets
}

export const imagesEveryTweet = (state: SlideState) => state.threadImages === "each" && canImageEveryTweet(state)

export function postedFlyerCount(state: SlideState): number {
  const flyers = state.generatedContent?.flyers.length ?? 0
  if (isSlidePost(state)) return Math.min(flyers, MAX_SLIDES)
  if (imagesEveryTweet(state)) return state.generatedContent?.threadPosts?.length ?? 1
  return Math.min(flyers, 1)
}

/** Where a flyer sits in its set, or undefined when it stands alone. */
export function slidePage(state: SlideState, index: number) {
  if (isSlidePost(state)) return { index, total: Math.min(state.generatedContent?.flyers.length ?? 1, MAX_SLIDES), swipe: true }
  if (imagesEveryTweet(state)) return { index, total: postedFlyerCount(state), swipe: false }
  return undefined
}

/** A flyer the user added but has not written yet. The label is shared, or the template's sample would print. */
export const blankFlyer = (flyers: FlyerContent[]): FlyerContent => ({
  id: `f${Date.now()}`,
  text: "",
  categoryLabel: flyers[0]?.categoryLabel,
  accentColor: flyers[0]?.accentColor,
  fontFamily: flyers[0]?.fontFamily,
  // Match the set: slides after the cover are designed, not another photo
  ...(flyers.some((f, i) => i > 0 && f.design) && { design: { layout: "point" as const } }),
})
