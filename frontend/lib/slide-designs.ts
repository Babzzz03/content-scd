import type { FlyerContent, SlideDesign, SlideLayout, SlideSide } from "@/lib/types"

// ─── Slide designs ────────────────────────────────────────────────────────────
// Keep the ids in step with backend/src/services/slideDesigns.js. A flyer with no
// design uses the photo template the user picked.

export const SLIDE_LAYOUTS: { id: SlideLayout; label: string }[] = [
  { id: "point", label: "One point" },
  { id: "stat", label: "Big number" },
  { id: "checklist", label: "Checklist" },
  { id: "mistakes", label: "Mistakes" },
  { id: "compare", label: "Side by side" },
  { id: "myth", label: "Myth and fact" },
  { id: "question", label: "Question and answer" },
  { id: "closing", label: "Closing" },
]

const SIDE: SlideSide = { title: "", items: [] }

/** Four ways to lay out the same kind of slide, so a set does not repeat itself. */
export const POINT_LOOKS = ["Photo first", "Words first", "Full photo", "Side by side"]

/** The next arrangement for every slide that has more than one. */
export const nextLook = <T extends { design?: SlideDesign }>(flyer: T): T =>
  flyer.design?.layout === "point"
    ? { ...flyer, design: { ...flyer.design, variant: ((flyer.design.variant ?? 0) + 1) % POINT_LOOKS.length } }
    : flyer

/** Spread over the set: neighbours differ, and another post starts with another one. */
export const withLooks = <T extends { design?: SlideDesign }>(flyers: T[], start = Math.floor(Math.random() * POINT_LOOKS.length)): T[] => {
  let used = 0
  return flyers.map((flyer) => (flyer.design?.layout === "point"
    ? { ...flyer, design: { ...flyer.design, variant: (start + used++) % POINT_LOOKS.length } }
    : flyer))
}

/** Switch layout without losing what was typed: unused parts stay on the flyer. */
export const withLayout = (design: SlideDesign | undefined, layout: SlideLayout): SlideDesign => ({
  left: SIDE, right: SIDE, items: [], ...design, layout,
})

/** Drop lines the user has not finished, which would print as empty rows. */
export const filledLines = (lines?: string[]) => (lines ?? []).map((l) => l.trim()).filter(Boolean)

/** These print the two sides large and leave the headline out. */
export const showsHeadline = (flyer: FlyerContent) => flyer.design?.layout !== "myth" && flyer.design?.layout !== "question"

/** What is still missing before this picture can be posted, or null when it is ready. */
export function missingPart(flyer: FlyerContent): string | null {
  const { design } = flyer
  if (flyer.customImageUrl) return null
  if (!flyer.hideHeadline && showsHeadline(flyer) && !flyer.text.trim()) return "has no headline"
  if (!design) return null
  const sides = [design.left, design.right]
  switch (design.layout) {
    case "stat": return design.stat?.trim() ? null : "has no number"
    case "checklist":
    case "mistakes": return filledLines(design.items).length ? null : "has an empty list"
    case "compare":
    case "myth":
    case "question": return sides.every((s) => filledLines(s?.items).length) ? null : "needs both sides filled in"
    default: return null
  }
}
