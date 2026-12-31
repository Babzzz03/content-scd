"use client"

import { useContext, type ComponentType, type CSSProperties, type ReactNode } from "react"
import { Backdrop, Brand, FitText, FlyerBrandContext, FramedPhoto, Rings, Subtext, resolve, tagText, type LayoutProps, type SlidePage } from "@/components/post-wizard/flyer-layouts"
import { AuraShapes, BauhausShapes, BentoShapes, CutoutShapes, GlassShapes, GridShapes, LuxeShapes, MinimalShapes, NeonShapes, PopSeams, PopShapes, RetroShapes, ScrapShapes, SoftShapes, SwissShapes, pressed, raised, type ShapesProps } from "@/components/post-wizard/flyer-shapes"
import { FLYER_FONT } from "@/lib/flyer-fonts"
import { INK, PAPER, alpha, legibleOn, mix, readableOn } from "@/lib/flyer-color"
import { filledLines } from "@/lib/slide-designs"
import type { FlyerLayout, SlideDesign, SlideLayout, SlideSide } from "@/lib/types"

// Designs for the inside of a carousel, and for posts whose content has a shape
// of its own, such as a checklist. They take their type and rhythm from the
// template picked for the cover, so a whole set reads as one piece.
// Inline styles only, for the same reason as flyer-layouts.tsx.

export interface DesignProps extends LayoutProps {
  design: SlideDesign
}

// ─── Theme ────────────────────────────────────────────────────────────────────

type Surface = "dark" | "paper" | "accent"

interface Theme {
  type: CSSProperties
  /** Inner slides alternate, so no two neighbours look the same */
  surfaces: [Surface, Surface]
  /** Page colours, when they are not simply tints of the accent */
  bases?: (accent: string) => { paper?: string; dark?: string }
  /** The surface for big numbers and the closing. Accent unless set. */
  loud?: Surface
  Shapes?: ComponentType<ShapesProps>
  /** Rows and columns that sit on the page */
  card?: (colors: Palette) => CSSProperties
  /** Added to every filled block, such as cards, bubbles and buttons */
  block?: CSSProperties
  tag?: (colors: Palette) => CSSProperties
  /** Where outlines do the separating, the accent need not be darkened to stand out */
  isOutlined?: boolean
  /** Room for a soft shadow around rows, which the text fitter would cut off */
  spread?: number
  /** Space above and below the content, where it sits inside a drawn panel */
  bodyPad?: number
  /** Quieter styles use smaller headlines */
  scale?: number
}

const THEMES: Record<FlyerLayout, Theme> = {
  "breaking":      { surfaces: ["dark", "paper"],  type: { fontFamily: FLYER_FONT.condensed, fontWeight: 400, lineHeight: 1.1, textTransform: "uppercase" } },
  "color-pop":     { surfaces: ["paper", "dark"],  type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 800, lineHeight: 1.02, letterSpacing: "-.03em" } },
  "editorial":     { surfaces: ["paper", "dark"],  type: { fontFamily: FLYER_FONT.serif, fontWeight: 400, lineHeight: 1.04, letterSpacing: "-.015em" } },
  "impact":        { surfaces: ["dark", "paper"],  type: { fontFamily: FLYER_FONT.wide, fontWeight: 900, fontStretch: "112%", lineHeight: 1, letterSpacing: "-.035em" } },
  "dramatic":      { surfaces: ["dark", "paper"],  type: { fontFamily: FLYER_FONT.display, fontWeight: 400, lineHeight: 1.06, letterSpacing: "-.01em" } },
  "badge":         { surfaces: ["paper", "dark"],  type: { fontFamily: FLYER_FONT.sans, fontWeight: 800, lineHeight: 1.08, letterSpacing: "-.035em" } },
  "gradient-text": { surfaces: ["dark", "paper"],  type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 700, lineHeight: 1.02, letterSpacing: "-.04em" } },
  "story":         { surfaces: ["dark", "paper"],  type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 800, lineHeight: 1.04, letterSpacing: "-.03em" } },
  "swiss": {
    surfaces: ["paper", "dark"], Shapes: SwissShapes,
    type: { fontFamily: FLYER_FONT.wide, fontWeight: 800, lineHeight: 0.98, letterSpacing: "-.035em", wordSpacing: ".05em" },
    bases: () => ({ paper: "#f3f2ee", dark: "#141414" }),
    card: (c) => ({ background: "transparent", borderRadius: 0, borderTop: `2px solid ${alpha(c.ink, 0.85)}`, paddingLeft: 0, paddingRight: 0 }),
    block: { borderRadius: 0 },
    tag: () => ({ border: "none", padding: 0, fontSize: 15, letterSpacing: "-.01em", textTransform: "none" }),
  },
  "aura": {
    surfaces: ["dark", "dark"], loud: "dark", Shapes: AuraShapes,
    type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 600, lineHeight: 1.02, letterSpacing: "-.04em" },
    bases: (accent) => ({ dark: mix(accent, "#07070d", 0.92) }),
    card: () => ({ background: alpha(PAPER, 0.09), border: `1.5px solid ${alpha(PAPER, 0.2)}` }),
    tag: () => ({ background: alpha(PAPER, 0.1), border: `1.5px solid ${alpha(PAPER, 0.24)}` }),
  },
  "cutout": {
    surfaces: ["paper", "paper"], Shapes: CutoutShapes,
    type: { fontFamily: FLYER_FONT.display, fontWeight: 400, lineHeight: 1.02, letterSpacing: "-.015em" },
    bases: (accent) => ({ paper: mix(accent, "#fdf6ea", 0.94) }),
    card: () => ({ background: PAPER, boxShadow: `0 5px 0 ${alpha(INK, 0.07)}` }),
    tag: (c) => ({ background: c.block, color: c.onBlock, border: "none", padding: "11px 17px" }),
  },
  "luxe": {
    surfaces: ["dark", "paper"], Shapes: LuxeShapes,
    type: { fontFamily: FLYER_FONT.serif, fontWeight: 400, lineHeight: 1.02, letterSpacing: "-.015em" },
    bases: (accent) => ({ paper: mix(accent, "#f8f3ea", 0.95), dark: mix(accent, "#100d0b", 0.9) }),
    card: (c) => ({ background: "transparent", borderRadius: 0, borderBottom: `1.5px solid ${alpha(c.strong, 0.5)}`, paddingLeft: 0, paddingRight: 0 }),
    block: { borderRadius: 4 },
    tag: (c) => ({ border: "none", padding: 0, color: c.strong, letterSpacing: ".2em", fontWeight: 700 }),
  },
  "pop": {
    surfaces: ["paper", "accent"], Shapes: PopShapes, isOutlined: true,
    type: { fontFamily: FLYER_FONT.wide, fontWeight: 900, fontStretch: "112%", lineHeight: 1, letterSpacing: "-.04em" },
    bases: (accent) => ({ paper: mix(accent, PAPER, 0.84) }),
    card: () => ({ background: PAPER, color: INK }),
    block: { border: `3.5px solid ${INK}`, boxShadow: `5px 5px 0 ${INK}` },
    tag: () => ({ background: PAPER, color: INK, border: `3px solid ${INK}`, padding: "9px 14px" }),
  },
  "glass": {
    surfaces: ["paper", "paper"], loud: "dark", Shapes: GlassShapes, spread: 10,
    type: { fontFamily: FLYER_FONT.sans, fontWeight: 700, lineHeight: 1.06, letterSpacing: "-.04em" },
    bases: (accent) => ({ paper: mix(accent, PAPER, 0.8), dark: mix(accent, "#0b0b16", 0.74) }),
    card: (c) => (c.ink === INK
      ? { background: alpha(PAPER, 0.55), border: `1.5px solid ${alpha(PAPER, 0.9)}`, boxShadow: `0 6px 16px ${alpha(INK, 0.07)}` }
      : { background: alpha(PAPER, 0.13), border: `1.5px solid ${alpha(PAPER, 0.28)}` }),
    tag: (c) => ({ background: alpha(PAPER, c.ink === INK ? 0.55 : 0.13), border: `1.5px solid ${alpha(PAPER, c.ink === INK ? 0.9 : 0.28)}` }),
  },
  "soft": {
    surfaces: ["paper", "paper"], loud: "paper", Shapes: SoftShapes, spread: 14,
    type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 700, lineHeight: 1.04, letterSpacing: "-.035em" },
    bases: (accent) => ({ paper: mix(accent, "#e9ebf0", 0.87) }),
    card: (c) => ({ background: c.bg, boxShadow: raised(6) }),
    block: { boxShadow: raised(6) },
    // The white half of the shadow would glow on the dark half of a myth slide
    tag: (c) => ({ background: c.ink === INK ? c.bg : c.card, border: "none", padding: "12px 18px", ...(c.ink === INK && { boxShadow: pressed(4) }) }),
  },
  "minimal": {
    surfaces: ["paper", "paper"], Shapes: MinimalShapes, scale: 0.8,
    type: { fontFamily: FLYER_FONT.sans, fontWeight: 600, lineHeight: 1.12, letterSpacing: "-.045em" },
    bases: () => ({ paper: "#fafaf8" }),
    card: (c) => ({ background: "transparent", borderRadius: 0, borderBottom: `1.5px solid ${alpha(c.ink, 0.13)}`, paddingLeft: 0, paddingRight: 0, fontWeight: 600 }),
    tag: (c) => ({ border: "none", padding: 0, color: c.soft, fontSize: 15, fontWeight: 600, letterSpacing: "-.01em", textTransform: "none" }),
  },
  "bento": {
    surfaces: ["paper", "paper"], Shapes: BentoShapes, bodyPad: 16, scale: 0.92,
    type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 700, lineHeight: 1.04, letterSpacing: "-.035em" },
    bases: (accent) => ({ paper: mix(accent, "#eeeef2", 0.88) }),
    card: (c) => ({ background: c.ink === INK ? c.bg : c.card }),
    tag: () => ({ border: "none", padding: 0 }),
  },
  "grid": {
    surfaces: ["dark", "dark"], Shapes: GridShapes, scale: 0.94,
    type: { fontFamily: FLYER_FONT.wide, fontWeight: 600, lineHeight: 1.04, letterSpacing: "-.04em" },
    bases: (accent) => ({ dark: mix(accent, "#090a0e", 0.95) }),
    card: (c) => ({ background: mix(c.bg, PAPER, 0.05), border: `1.5px solid ${alpha(c.ink, 0.18)}`, borderRadius: 8 }),
    block: { borderRadius: 8 },
    tag: (c) => ({ border: "none", padding: 0, color: c.strong, fontFamily: FLYER_FONT.mono, fontSize: 14, fontWeight: 600, letterSpacing: 0 }),
  },
  "retro": {
    surfaces: ["paper", "paper"], Shapes: RetroShapes,
    type: { fontFamily: FLYER_FONT.display, fontWeight: 400, lineHeight: 1, letterSpacing: "-.01em" },
    bases: (accent) => ({ paper: mix(accent, "#f8ecd4", 0.93), dark: mix(accent, "#2a1710", 0.86) }),
    card: (c) => ({ background: c.ink === INK ? "#fffaf0" : c.card, borderRadius: 100, paddingLeft: ".8em" }),
    tag: (c) => ({ background: c.block, color: c.onBlock, border: "none", padding: "11px 17px" }),
  },
  "neon": {
    surfaces: ["dark", "dark"], loud: "dark", Shapes: NeonShapes,
    type: { fontFamily: FLYER_FONT.wide, fontWeight: 800, fontStretch: "108%", lineHeight: 1.02, letterSpacing: "-.035em" },
    bases: (accent) => ({ dark: mix(accent, "#07060d", 0.95) }),
    card: (c) => ({ background: alpha(c.block, 0.1), border: `2px solid ${alpha(c.block, 0.75)}`, borderRadius: 14 }),
    tag: (c) => ({ border: `2px solid ${c.block}`, color: PAPER }),
  },
  "scrap": {
    surfaces: ["paper", "paper"], Shapes: ScrapShapes,
    type: { fontFamily: FLYER_FONT.serif, fontWeight: 400, lineHeight: 1, letterSpacing: "-.02em" },
    bases: (accent) => ({ paper: mix(accent, "#fbf8f1", 0.95) }),
    card: () => ({ background: PAPER, borderRadius: 3, boxShadow: `0 4px 9px ${alpha(INK, 0.11)}` }),
    block: { borderRadius: 4 },
    tag: (c) => ({ background: c.block, color: c.onBlock, border: "none", borderRadius: 2 }),
    spread: 8,
  },
  "bauhaus": {
    surfaces: ["paper", "paper"], Shapes: BauhausShapes,
    type: { fontFamily: FLYER_FONT.grotesque, fontWeight: 800, lineHeight: 0.98, letterSpacing: "-.04em" },
    bases: (accent) => ({ paper: mix(accent, "#f6f1e6", 0.94) }),
    card: () => ({ background: PAPER, borderRadius: 0 }),
    block: { borderRadius: 0 },
    tag: () => ({ background: INK, color: PAPER, border: "none", borderRadius: 0 }),
  },
}

/** Hard shadows fall outside the box, where the text fitter would cut them off. */
const SHADOW_ROOM = "0 7px 7px 0"

interface Palette {
  bg: string
  ink: string
  soft: string
  /** The accent, adjusted until it can be read on `bg` */
  strong: string
  card: string
  /** A filled block that stands out from `bg`, and the text on it */
  block: string
  onBlock: string
}

const palette = (surface: Surface, accent: string, bases: { paper?: string; dark?: string } = {}): Palette => {
  if (surface === "accent") {
    const ink = readableOn(accent)
    return { bg: accent, ink, soft: alpha(ink, 0.86), strong: ink, card: alpha(ink, 0.12), block: ink, onBlock: legibleOn(accent, ink) }
  }
  if (surface === "paper") {
    const bg = bases.paper ?? mix(accent, PAPER, 0.93)
    const block = legibleOn(accent, bg, 3)
    return { bg, ink: INK, soft: "#454a55", strong: legibleOn(accent, bg), card: PAPER, block, onBlock: readableOn(block) }
  }
  const bg = bases.dark ?? mix(accent, INK, 0.86)
  const block = legibleOn(accent, bg, 3)
  return { bg, ink: PAPER, soft: "rgba(255,255,255,.84)", strong: legibleOn(accent, bg), card: alpha(PAPER, 0.09), block, onBlock: readableOn(block) }
}

/** Space for the shadows of rows, taken back outside so the rows still line up with the headline. */
const shadowRoom = ({ spread, block }: Theme): { box?: CSSProperties; rows?: CSSProperties } => {
  if (spread) return { box: { width: `calc(100% + ${spread * 2}px)`, marginInline: -spread }, rows: { padding: spread } }
  return block?.boxShadow ? { rows: { padding: SHADOW_ROOM } } : {}
}

const outlined = (theme: Theme, accent: string) => (theme.isOutlined ? { strong: INK, block: accent, onBlock: readableOn(accent) } : {})

// ─── Shared parts ─────────────────────────────────────────────────────────────

const PAD = 36
const HEADER = 34
const FOOTER = 40
const GAP = 22

function setup(p: DesignProps, forced?: Surface) {
  const base = resolve(p)
  const theme = THEMES[p.template.layout]
  const { index = 0, total = 1, swipe = false } = p.page ?? {}
  // The accent surface is loud, so it is kept for big numbers and the closing.
  // Two in a row would cancel each other out.
  const beforeClosing = swipe && index === total - 2
  const loud = theme.loud ?? "accent"
  const usual = theme.surfaces[index % 2]
  const inner = beforeClosing && usual === loud ? theme.surfaces[(index + 1) % 2] : usual
  const wanted = forced ?? (p.design.layout === "stat" && !beforeClosing ? "accent" : inner)
  const surface = wanted === "accent" ? loud : wanted
  const bases = theme.bases?.(base.accent)
  const colors = {
    ...palette(surface, base.accent, bases),
    ...(surface === "paper" && outlined(theme, base.accent)),
  }
  return {
    ...base,
    theme,
    bases,
    card: { ...theme.block, ...theme.card?.(colors) } as CSSProperties,
    swipe,
    colors,
    type: { ...theme.type, ...(p.fontFamily && { fontFamily: p.fontFamily }), color: p.headlineColor ?? colors.ink } as CSSProperties,
    /** Height left for the content between the header and footer */
    room: p.h - 2 * (PAD + base.safe) - HEADER - GAP - (swipe ? FOOTER + GAP : 0) - 2 * (theme.bodyPad ?? 0),
    scale: theme.scale ?? 1,
    shadow: shadowRoom(theme),
  }
}

type Setup = ReturnType<typeof setup>

const Icon = ({ d, size = "1em", color, stroke = 3 }: { d: string; size?: string | number; color: string; stroke?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", flexShrink: 0, width: size, height: size }} aria-hidden="true">
    <path d={d} />
  </svg>
)
const TICK = "M5 12.5l4.5 4.5L19 7.5"
const CROSS = "M6.5 6.5l11 11M17.5 6.5l-11 11"
const ARROW = "M5 12h14M13 6l6 6-6 6"

/** Drawn over the cover, which is a photo template and knows nothing about slides. */
export function SwipeCue({ w, h, accent, flipped }: { w: number; h: number; accent: string; flipped?: boolean }) {
  return (
    <div style={{ position: "absolute", right: w * 0.05, top: h * (flipped ? 0.7 : 0.36), width: 58, height: 58, borderRadius: "50%", background: accent, border: `3px solid ${PAPER}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Icon d={ARROW} size={28} color={readableOn(accent)} />
    </div>
  )
}

function Progress({ page, colors }: { page: SlidePage; colors: Palette }) {
  const isLast = page.index === page.total - 1
  return (
    <div style={{ height: FOOTER, flexShrink: 0, display: "flex", alignItems: "center", gap: 16 }}>
      <div style={{ flex: 1, display: "flex", gap: 6 }}>
        {Array.from({ length: page.total }, (_, i) => (
          <span key={i} style={{ flex: i === page.index ? 2.4 : 1, height: 6, borderRadius: 6, background: i <= page.index ? colors.strong : alpha(colors.ink, 0.2) }} />
        ))}
      </div>
      {!isLast && (
        <span style={{ width: FOOTER, height: FOOTER, borderRadius: "50%", background: colors.block, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Icon d={ARROW} size={20} color={colors.onBlock} />
        </span>
      )}
    </div>
  )
}

/** These leave the top right empty. The others need calm behind their text. */
const isOpen = ({ layout, variant, stat = "" }: SlideDesign) => (layout === "point" && !variant) || (layout === "stat" && stat.length < 4)

/** Background, header and footer that every design shares. */
function Frame({ p, s, photo = "none", justify = "space-between", hideBrand, children }: {
  p: DesignProps
  s: Setup
  /** "clear" is for words on a card of their own: the photo only darkens at the edges */
  photo?: "none" | "top" | "full" | "clear"
  justify?: CSSProperties["justifyContent"]
  hideBrand?: boolean
  children: ReactNode
}) {
  const { w, h, page } = p
  const { bg, ink, strong } = s.colors
  // Rings sit on the edge between two slides, so they join up when swiped
  const side = page?.swipe && page.index % 2 === 0 ? "0%" : "100%"
  const showPhoto = photo !== "none" && p.imageUrl
  const { Shapes } = s.theme
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: bg }}>
      {showPhoto ? (
        <>
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: photo === "top" ? "52%" : "100%", overflow: "hidden" }}><Backdrop src={p.imageUrl} accent={s.accent} /></div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: photo === "top" ? "52.5%" : "100%", background: photo === "top"
            ? `linear-gradient(to bottom, ${alpha(bg, 0.62)} 0%, ${alpha(bg, 0.2)} 34%, ${alpha(bg, 0.8)} 74%, ${bg} 98%)`
            : photo === "clear"
            ? `linear-gradient(to bottom, ${alpha(bg, 0.62)} 0%, ${alpha(bg, 0.08)} 26%, ${alpha(bg, 0.08)} 68%, ${alpha(bg, 0.8)} 100%)`
            : `linear-gradient(to bottom, ${alpha(bg, 0.7)} 0%, ${alpha(bg, 0.6)} 40%, ${alpha(bg, 0.88)} 100%)` }} />
        </>
      ) : (
        Shapes
          ? <Shapes w={w} h={h} accent={s.accent} page={page} bg={bg} ink={ink} strong={strong} quiet={!isOpen(p.design)} />
          : <Rings color={alpha(strong, 0.3)} cx={side} cy="24%" count={7} step={46} strokeWidth={2} />
      )}
      <div style={{ position: "absolute", inset: 0, padding: `${PAD + s.safe}px ${PAD}px`, display: "flex", flexDirection: "column", gap: GAP }}>
        <div style={{ height: HEADER, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          {s.tag ? <span style={{ ...tagText, color: ink, border: `2px solid ${alpha(ink, 0.32)}`, borderRadius: 100, padding: "9px 15px", ...s.theme.tag?.(s.colors) }}>{s.tag}</span> : <span />}
          {!hideBrand && <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={ink} size={16} />}
        </div>
        <div style={{ flex: "1 1 0", minHeight: 0, display: "flex", flexDirection: "column", justifyContent: justify, gap: 16, paddingBlock: s.theme.bodyPad }}>{children}</div>
        {page?.swipe && <Progress page={page} colors={s.colors} />}
      </div>
    </div>
  )
}

// ─── One point ────────────────────────────────────────────────────────────────
// Four arrangements of the same content, see POINT_LOOKS. Each works with and
// without a photo.

const numberChip = (s: Setup, number: number | undefined, size: number, style?: CSSProperties) => number ? (
  <span style={{ ...s.type, minWidth: size, height: size, padding: "0 12px", borderRadius: size * 0.27, background: s.colors.block, color: s.colors.onBlock, fontSize: size * 0.6, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, alignSelf: "flex-start", ...s.theme.block, ...style }}>{number}</span>
) : null

function PointPhotoFirst(p: DesignProps) {
  const s = setup(p)
  const { number } = p.design
  const { colors, room, title, sub } = s
  return (
    <Frame p={p} s={s} justify="flex-end">
      {p.imageUrl ? (
        <div style={{ position: "relative", flex: "1 1 0", minHeight: 0 }}>
          <FramedPhoto src={p.imageUrl} accent={s.accent} frame={{ borderRadius: 24 }} />
          {numberChip(s, number, 74, { position: "absolute", left: 18, bottom: -22 })}
        </div>
      ) : number ? (
        <div style={{ ...s.type, color: colors.strong, fontSize: Math.min(230, room * 0.44), lineHeight: 0.92, marginBottom: "auto" }}>{String(number).padStart(2, "0")}</div>
      ) : (
        <span style={{ width: 84, height: 12, borderRadius: 12, background: colors.block, flexShrink: 0, marginBottom: 8 }} />
      )}
      {p.imageUrl && number && <span style={{ height: 14, flexShrink: 0 }} />}
      {title && <FitText maxH={room * (p.imageUrl ? 0.3 : 0.36)} max={(p.imageUrl ? 58 : number ? 66 : 74) * s.scale} style={s.type}>{title}</FitText>}
      <Subtext color={colors.soft} size={22}>{sub}</Subtext>
    </Frame>
  )
}

function PointWordsFirst(p: DesignProps) {
  const s = setup(p)
  const { colors, room, title, sub } = s
  return (
    <Frame p={p} s={s} justify="flex-start">
      {numberChip(s, p.design.number, 58)}
      {title && <FitText maxH={room * (p.imageUrl ? 0.27 : 0.4)} max={(p.imageUrl ? 56 : 80) * s.scale} style={s.type}>{title}</FitText>}
      <Subtext color={colors.soft} size={p.imageUrl ? 21 : 24}>{sub}</Subtext>
      <div style={{ position: "relative", flex: "1 1 0", minHeight: 0, marginTop: 6 }}>
        {p.imageUrl
          ? <FramedPhoto src={p.imageUrl} accent={s.accent} frame={{ borderRadius: 24, ...(s.theme.block?.border && { border: s.theme.block.border }) }} />
          : <span style={{ position: "absolute", left: 0, bottom: 0, width: "46%", height: 12, borderRadius: 12, background: colors.block }} />}
      </div>
    </Frame>
  )
}

/** The words stand on a filled card, over the photo or in the middle of the page. */
function PointFullPhoto(p: DesignProps) {
  const s = setup(p, p.imageUrl ? "dark" : undefined)
  const { colors, room, title, sub } = s
  const isClear = !colors.block || colors.block === colors.bg
  const bg = isClear ? colors.card : colors.block
  const ink = isClear ? colors.ink : colors.onBlock
  return (
    <Frame p={p} s={s} photo="clear" justify={p.imageUrl ? "flex-end" : "center"}>
      <div style={{ background: bg, borderRadius: 26, padding: p.imageUrl ? "26px 26px 28px" : "44px 34px 46px", display: "flex", flexDirection: "column", gap: 14, flexShrink: 0, ...s.theme.block }}>
        {p.design.number && <span style={{ ...tagText, color: ink, fontSize: 20 }}>{String(p.design.number).padStart(2, "0")}</span>}
        {title && <FitText maxH={room * (p.imageUrl ? 0.3 : 0.42)} max={(p.imageUrl ? 54 : 70) * s.scale} style={{ ...s.type, color: p.headlineColor ?? ink }}>{title}</FitText>}
        <Subtext color={alpha(ink, 0.88)} size={p.imageUrl ? 20 : 23}>{sub}</Subtext>
      </div>
    </Frame>
  )
}

function PointSideBySide(p: DesignProps) {
  const s = setup(p)
  const { colors, room, title, sub } = s
  const column = (p.w - 2 * PAD) * 0.54
  // The fitter cannot see a long word running into the photo, so it is sized here
  const longest = Math.max(1, ...title.split(/\s+/).map((word) => word.length))
  return (
    <Frame p={p} s={s} justify="center">
      <div style={{ display: "flex", alignItems: "stretch", gap: 22, height: "100%" }}>
        <div style={{ width: p.imageUrl ? column : "84%", minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 18 }}>
          {numberChip(s, p.design.number, 62) ?? <span style={{ width: 62, height: 10, borderRadius: 10, background: colors.block, flexShrink: 0 }} />}
          {title && <FitText maxH={room * 0.52} max={Math.min((p.imageUrl ? 46 : 68) * s.scale, (p.imageUrl ? column : column * 1.5) / (longest * 0.64))} style={s.type}>{title}</FitText>}
          <Subtext color={colors.soft} size={p.imageUrl ? 19 : 23} style={{ WebkitLineClamp: 6 }}>{sub}</Subtext>
        </div>
        {p.imageUrl ? (
          <div style={{ position: "relative", flex: "1 1 0", minWidth: 0, marginRight: -PAD }}>
            <FramedPhoto src={p.imageUrl} accent={s.accent} frame={{ borderRadius: "28px 0 0 28px" }} />
          </div>
        ) : (
          <span style={{ width: 16, borderRadius: 16, marginLeft: "auto", background: colors.block }} />
        )}
      </div>
    </Frame>
  )
}

// In the order of POINT_LOOKS in lib/slide-designs.ts
function Point(p: DesignProps) {
  switch (p.design.variant) {
    case 1: return <PointWordsFirst {...p} />
    case 2: return <PointFullPhoto {...p} />
    case 3: return <PointSideBySide {...p} />
    default: return <PointPhotoFirst {...p} />
  }
}

// ─── Big number ───────────────────────────────────────────────────────────────
function Stat(p: DesignProps) {
  const s = setup(p)
  const { colors, room, title, sub } = s
  return (
    <Frame p={p} s={s} justify="center">
      <FitText maxH={room * 0.5} max={250} min={40} style={{ ...s.type, color: colors.strong, lineHeight: 1, whiteSpace: "nowrap" }}>{p.design.stat ?? ""}</FitText>
      <span style={{ width: 84, height: 8, borderRadius: 8, background: colors.block, flexShrink: 0, marginBlock: 6 }} />
      {title && <FitText maxH={room * 0.26} max={50} style={s.type}>{title}</FitText>}
      <Subtext color={colors.soft} size={22}>{sub}</Subtext>
    </Frame>
  )
}

// ─── Checklist and mistakes ───────────────────────────────────────────────────
function List(p: DesignProps) {
  const isMistakes = p.design.layout === "mistakes"
  const s = setup(p, p.imageUrl ? "dark" : undefined)
  const { colors, room, title, sub } = s
  const rows = filledLines(p.design.items)
  // A photo needs air above the headline, or the text hides it
  const head = room * (p.imageUrl ? 0.38 : 0.3)
  const showSub = sub && rows.length <= 3
  return (
    <Frame p={p} s={s} photo="top" justify="flex-end">
      <div style={{ height: head, flexShrink: 0, display: "flex", flexDirection: "column", justifyContent: p.imageUrl ? "flex-end" : "flex-start", gap: 12 }}>
        {title && <FitText maxH={head * (p.imageUrl ? 0.62 : showSub ? 0.62 : 0.94)} max={64 * s.scale} style={s.type}>{title}</FitText>}
        {showSub && !p.imageUrl && <Subtext color={colors.soft} size={19}>{sub}</Subtext>}
      </div>
      <FitText maxH={room - head - 16} max={rows.length > 4 ? 24 : 27} min={12} style={{ fontFamily: FLYER_FONT.sans, fontWeight: 700, lineHeight: 1.2, color: colors.ink, ...s.shadow.box }}>
        <div style={{ display: "flex", flexDirection: "column", gap: ".5em", ...s.shadow.rows }}>
          {rows.map((row, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: ".68em", background: colors.card, borderRadius: ".7em", padding: ".62em .74em", ...s.card }}>
              <span style={{ width: "1.6em", height: "1.6em", flexShrink: 0, borderRadius: isMistakes ? "50%" : ".45em", background: isMistakes ? MISS : colors.block, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Icon d={isMistakes ? CROSS : TICK} color={isMistakes ? PAPER : colors.onBlock} stroke={3.4} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>{row}</span>
            </div>
          ))}
        </div>
      </FitText>
    </Frame>
  )
}

// Wrong is red in every brand's colours, or it would not read as wrong
const MISS = "#d92d3a"

// ─── Side by side ─────────────────────────────────────────────────────────────
function Compare(p: DesignProps) {
  const s = setup(p, p.imageUrl ? "dark" : undefined)
  const { colors, room, title } = s
  const head = room * (p.imageUrl ? 0.4 : 0.32)
  // Two columns need a filled shape to read as a pair, so a line-only card gets a tint
  const isLineCard = s.card.background === "transparent"
  const plain = isLineCard ? alpha(colors.ink, 0.07) : (s.card.background as string | undefined) ?? colors.card
  // The fitter cannot see one column spilling into the other, so long words are sized here
  const longest = Math.max(...[p.design.left, p.design.right].flatMap((side) => (side?.title ?? "").split(/\s+/)).map((word) => word.length))
  const titleSize = `${Math.min(1.3, 11.4 / longest).toFixed(2)}em`
  const column = (side: SlideSide | undefined, bg: string, ink: string) => (
    <div style={{ flex: "1 1 0", minWidth: 0, borderRadius: ".95em", ...(!isLineCard && { border: s.card.border, boxShadow: s.card.boxShadow }), ...s.theme.block, background: bg, color: ink, padding: "1.25em 1em", display: "flex", flexDirection: "column", gap: ".8em" }}>
      <div style={{ fontSize: titleSize, fontWeight: 800, lineHeight: 1.1, letterSpacing: "-.02em", paddingRight: ".4em" }}>{side?.title}</div>
      <span style={{ height: 2, background: alpha(ink === PAPER ? PAPER : INK, 0.2) }} />
      {filledLines(side?.items).map((row, i) => (
        <div key={i} style={{ display: "flex", gap: ".55em", lineHeight: 1.25 }}>
          <span style={{ width: ".42em", height: ".42em", borderRadius: "50%", background: ink, flexShrink: 0, marginTop: ".42em" }} />
          <span style={{ flex: 1, minWidth: 0 }}>{row}</span>
        </div>
      ))}
    </div>
  )
  return (
    <Frame p={p} s={s} photo="top" justify="flex-end">
      <div style={{ height: head, flexShrink: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
        {title && <FitText maxH={head * (p.imageUrl ? 0.62 : 0.96)} max={62 * s.scale} style={s.type}>{title}</FitText>}
      </div>
      <FitText maxH={room - head - 16} max={23} min={11} style={{ fontFamily: FLYER_FONT.sans, fontWeight: 600, textWrap: "wrap", ...s.shadow.box }}>
        <div style={{ position: "relative", display: "flex", alignItems: "stretch", gap: ".7em", ...s.shadow.rows }}>
          {column(p.design.left, plain, (s.card.color as string | undefined) ?? colors.ink)}
          {colors.block === plain ? column(p.design.right, INK, PAPER) : column(p.design.right, colors.block, colors.onBlock)}
          <span style={{ position: "absolute", left: "50%", top: "1.2em", width: "2em", height: "2em", marginLeft: "-1em", borderRadius: "50%", background: colors.ink, color: colors.bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: ".78em", fontWeight: 800, boxShadow: `0 0 0 .2em ${colors.bg}` }}>vs</span>
        </div>
      </FitText>
    </Frame>
  )
}

// ─── Myth and fact ────────────────────────────────────────────────────────────
function Myth(p: DesignProps) {
  const s = setup(p, "dark")
  const { w, h, page } = p
  const { accent, colors, tag, safe, swipe } = s
  // Neighbouring slides swap, so several myths in a row do not look the same
  const factSurface = swipe && page && page.index % 2 === 0 ? "paper" : "accent"
  const fact = { ...palette(factSurface, accent, s.bases), ...(factSurface === "paper" && outlined(s.theme, accent)) }
  const split = 0.47
  const slope = 34
  const badge = (label: string, icon: string, bg: string, ink: string): ReactNode => (
    <span style={{ ...tagText, fontSize: 17, display: "inline-flex", alignItems: "center", gap: 9, background: bg, color: ink, borderRadius: 100, padding: "9px 18px 9px 11px", flexShrink: 0 }}>
      <Icon d={icon} size={21} color={ink} stroke={3.6} />{label}
    </span>
  )
  const top = h * split
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: colors.bg }}>
      {p.imageUrl && (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, width: "100%", height: top + slope, overflow: "hidden" }}><Backdrop src={p.imageUrl} accent={accent} filter="saturate(.35)" /></div>
          <div style={{ position: "absolute", left: 0, top: 0, width: "100%", height: top + slope, background: `linear-gradient(to bottom, ${alpha(colors.bg, 0.74)}, ${alpha(colors.bg, 0.88)})` }} />
        </>
      )}
      <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
        <polygon points={`0,${top + slope} ${w},${top - slope} ${w},${h} 0,${h}`} fill={fact.bg} />
        {s.theme.isOutlined && <line x1={0} y1={top + slope} x2={w} y2={top - slope} stroke={INK} strokeWidth={5} />}
      </svg>
      {s.theme.Shapes === PopShapes && <PopSeams w={w} h={h} accent={accent} page={page} />}
      <div style={{ position: "absolute", left: PAD, right: PAD, top: PAD + safe, height: HEADER, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        {tag ? <span style={{ ...tagText, color: PAPER, border: `2px solid ${alpha(PAPER, 0.34)}`, borderRadius: 100, padding: "9px 15px", ...s.theme.tag?.(colors) }}>{tag}</span> : <span />}
        <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={PAPER} size={16} />
      </div>
      <div style={{ position: "absolute", left: PAD, right: PAD, top: PAD + safe + HEADER + GAP, height: top - slope - (PAD + safe + HEADER + GAP) - 4, display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 14 }}>
        {badge("Myth", CROSS, MISS, PAPER)}
        <FitText maxH={top - slope - (PAD + safe + HEADER + GAP) - 62} max={46} style={{ ...s.type, color: alpha(PAPER, 0.9) }}>&ldquo;{filledLines(p.design.left?.items)[0]?.replace(/^["“]|["”]$/g, "")}&rdquo;</FitText>
      </div>
      <div style={{ position: "absolute", left: PAD, right: PAD, top: top + slope + 14, bottom: PAD + safe + (swipe ? FOOTER + 14 : 0), display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 16 }}>
        {badge("Fact", TICK, fact.block, fact.onBlock)}
        <FitText maxH={h - top - slope - PAD - safe - (swipe ? FOOTER + 14 : 0) - 78} max={62} style={{ ...s.type, color: p.headlineColor ?? fact.ink }}>{filledLines(p.design.right?.items)[0] ?? ""}</FitText>
      </div>
      {page?.swipe && <div style={{ position: "absolute", left: PAD, right: PAD, bottom: PAD + safe }}><Progress page={page} colors={fact} /></div>}
    </div>
  )
}

// ─── Question and answer ──────────────────────────────────────────────────────
function Question(p: DesignProps) {
  const s = setup(p, p.imageUrl ? "dark" : undefined)
  const { colors, room } = s
  const { name } = useContext(FlyerBrandContext)
  const answerBg = colors.bg === PAPER || colors.ink === INK ? INK : PAPER
  const answerInk = readableOn(answerBg)
  const label: CSSProperties = { ...tagText, textTransform: "none", letterSpacing: 0, fontSize: 16, color: colors.soft }
  return (
    <Frame p={p} s={s} photo="full" justify="center">
      <div style={{ alignSelf: "flex-end", width: "90%", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
        <span style={label}>You asked</span>
        <div style={{ width: "100%", background: colors.block, borderRadius: "30px 30px 6px 30px", padding: "24px 28px", border: s.theme.block?.border, boxShadow: s.theme.block?.boxShadow }}>
          <FitText maxH={room * 0.32} max={50} style={{ ...s.type, color: colors.onBlock }}>{filledLines(p.design.left?.items)[0] ?? ""}</FitText>
        </div>
      </div>
      <div style={{ alignSelf: "flex-start", width: "90%", display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}>
        <span style={label}>{name || "Our answer"}</span>
        <div style={{ width: "100%", background: answerBg, borderRadius: "30px 30px 30px 6px", padding: "24px 28px", border: s.theme.block?.border, boxShadow: s.theme.block?.boxShadow }}>
          <FitText maxH={room * 0.32} max={31} style={{ fontFamily: FLYER_FONT.sans, fontWeight: 700, lineHeight: 1.28, letterSpacing: "-.015em", color: answerInk }}>{filledLines(p.design.right?.items)[0] ?? ""}</FitText>
        </div>
      </div>
    </Frame>
  )
}

// ─── Closing ──────────────────────────────────────────────────────────────────
function Closing(p: DesignProps) {
  const s = setup(p, "accent")
  const { colors, room, title, sub } = s
  const { website } = useContext(FlyerBrandContext)
  const button = p.design.button?.trim()
  // A long button pushes the address onto its own line, so the title gives up that room
  const stacked = !!button && button.length + website.length > 28
  return (
    <Frame p={p} s={{ ...s, tag: "" }} hideBrand justify="space-between">
      <div style={{ display: "flex", marginTop: -HEADER - GAP - (s.theme.bodyPad ?? 0) }}><Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={colors.ink} size={26} /></div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 18 }}>
        {title && <FitText maxH={room * (stacked ? 0.36 : 0.42)} max={(stacked ? 74 : 86) * s.scale} style={s.type}>{title}</FitText>}
        <Subtext color={colors.soft} size={23}>{sub}</Subtext>
        {(button || website) && (
          <div style={{ width: "100%", display: "flex", ...(stacked ? { flexDirection: "column", alignItems: "flex-start" } : { alignItems: "center" }), gap: stacked ? 16 : 20, marginTop: 6 }}>
            {button && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 12, background: colors.block, color: colors.onBlock, borderRadius: 100, padding: "17px 26px", fontFamily: FLYER_FONT.sans, fontSize: 22, fontWeight: 800, lineHeight: 1, whiteSpace: "nowrap", ...s.theme.block }}>
                {button}<Icon d={ARROW} size={22} color={colors.onBlock} />
              </span>
            )}
            {website && <span style={{ fontFamily: FLYER_FONT.sans, fontSize: 20, fontWeight: 700, lineHeight: 1, color: colors.ink, whiteSpace: "nowrap" }}>{website}</span>}
          </div>
        )}
      </div>
    </Frame>
  )
}

export const DESIGN_COMPONENTS: Record<SlideLayout, ComponentType<DesignProps>> = {
  point: Point,
  stat: Stat,
  checklist: List,
  mistakes: List,
  compare: Compare,
  myth: Myth,
  question: Question,
  closing: Closing,
}
