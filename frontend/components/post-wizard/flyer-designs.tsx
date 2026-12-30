"use client"

import { useContext, type ComponentType, type CSSProperties, type ReactNode } from "react"
import { Brand, FitText, FlyerBrandContext, Rings, Subtext, resolve, tagText, type LayoutProps } from "@/components/post-wizard/flyer-layouts"
import { FLYER_FONT } from "@/lib/flyer-fonts"
import { INK, PAPER, alpha, legibleOn, mix, readableOn } from "@/lib/flyer-color"
import { filledLines } from "@/lib/slide-designs"
import type { FlyerLayout, SlideDesign, SlideLayout, SlideSide } from "@/lib/types"

// Designs for the inside of a carousel, and for posts whose content has a shape
// of its own, such as a checklist. They take their type and rhythm from the
// template picked for the cover, so a whole set reads as one piece.
// Inline styles only, for the same reason as flyer-layouts.tsx.

export interface SlidePage {
  index: number
  total: number
  /** Swiped as a set, so slides show progress. Pictures in a thread stand alone. */
  swipe: boolean
}

export interface DesignProps extends LayoutProps {
  design: SlideDesign
  page?: SlidePage
}

// ─── Theme ────────────────────────────────────────────────────────────────────

type Surface = "dark" | "paper" | "accent"

interface Theme {
  type: CSSProperties
  /** Inner slides alternate, so no two neighbours look the same */
  surfaces: [Surface, Surface]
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
}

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

const palette = (surface: Surface, accent: string): Palette => {
  if (surface === "accent") {
    const ink = readableOn(accent)
    return { bg: accent, ink, soft: alpha(ink, 0.86), strong: ink, card: alpha(ink, 0.12), block: ink, onBlock: legibleOn(accent, ink) }
  }
  if (surface === "paper") {
    const bg = mix(accent, PAPER, 0.93)
    const block = legibleOn(accent, bg, 3)
    return { bg, ink: INK, soft: "#454a55", strong: legibleOn(accent, bg), card: PAPER, block, onBlock: readableOn(block) }
  }
  const bg = mix(accent, INK, 0.86)
  const block = legibleOn(accent, bg, 3)
  return { bg, ink: PAPER, soft: "rgba(255,255,255,.84)", strong: legibleOn(accent, bg), card: alpha(PAPER, 0.09), block, onBlock: readableOn(block) }
}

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
  const surface = forced ?? (p.design.layout === "stat" && !beforeClosing ? "accent" : theme.surfaces[index % 2])
  const colors = palette(surface, base.accent)
  return {
    ...base,
    swipe,
    colors,
    type: { ...theme.type, ...(p.fontFamily && { fontFamily: p.fontFamily }), color: p.headlineColor ?? colors.ink } as CSSProperties,
    /** Height left for the content between the header and footer */
    room: p.h - 2 * (PAD + base.safe) - HEADER - GAP - (swipe ? FOOTER + GAP : 0),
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
export function SwipeCue({ w, h, accent }: { w: number; h: number; accent: string }) {
  return (
    <div style={{ position: "absolute", right: w * 0.05, top: h * 0.36, width: 58, height: 58, borderRadius: "50%", background: accent, border: `3px solid ${PAPER}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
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

/** Background, header and footer that every design shares. */
function Frame({ p, s, photo = "none", justify = "space-between", hideBrand, children }: {
  p: DesignProps
  s: Setup
  photo?: "none" | "top" | "full"
  justify?: CSSProperties["justifyContent"]
  hideBrand?: boolean
  children: ReactNode
}) {
  const { w, h, page } = p
  const { bg, ink, strong } = s.colors
  // Rings sit on the edge between two slides, so they join up when swiped
  const side = page?.swipe && page.index % 2 === 0 ? "0%" : "100%"
  const showPhoto = photo !== "none" && p.imageUrl
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: bg }}>
      {showPhoto ? (
        <>
          <img src={p.imageUrl!} alt="" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: photo === "top" ? "52%" : "100%", objectFit: "cover", objectPosition: "50% 30%" }} />
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: photo === "top" ? "52.5%" : "100%", background: photo === "top"
            ? `linear-gradient(to bottom, ${alpha(bg, 0.62)} 0%, ${alpha(bg, 0.2)} 34%, ${alpha(bg, 0.8)} 74%, ${bg} 98%)`
            : `linear-gradient(to bottom, ${alpha(bg, 0.7)} 0%, ${alpha(bg, 0.6)} 40%, ${alpha(bg, 0.88)} 100%)` }} />
        </>
      ) : (
        <Rings color={alpha(strong, 0.3)} cx={side} cy="24%" count={7} step={46} strokeWidth={2} />
      )}
      <div style={{ position: "absolute", inset: 0, padding: `${PAD + s.safe}px ${PAD}px`, display: "flex", flexDirection: "column", gap: GAP }}>
        <div style={{ height: HEADER, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          {s.tag ? <span style={{ ...tagText, color: ink, border: `2px solid ${alpha(ink, 0.32)}`, borderRadius: 100, padding: "9px 15px" }}>{s.tag}</span> : <span />}
          {!hideBrand && <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={ink} size={16} />}
        </div>
        <div style={{ flex: "1 1 0", minHeight: 0, display: "flex", flexDirection: "column", justifyContent: justify, gap: 16 }}>{children}</div>
        {page?.swipe && <Progress page={page} colors={s.colors} />}
      </div>
    </div>
  )
}

// ─── One point ────────────────────────────────────────────────────────────────
function Point(p: DesignProps) {
  const s = setup(p)
  const { number } = p.design
  const { colors, room, title, sub } = s
  return (
    <Frame p={p} s={s} justify="flex-end">
      {p.imageUrl ? (
        <div style={{ position: "relative", flex: "1 1 0", minHeight: 0 }}>
          <div style={{ position: "absolute", inset: 0, borderRadius: 24, overflow: "hidden" }}>
            <img src={p.imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 30%", display: "block" }} />
          </div>
          {number && (
            <span style={{ ...s.type, position: "absolute", left: 18, bottom: -22, minWidth: 74, height: 74, padding: "0 14px", borderRadius: 20, background: colors.block, color: colors.onBlock, fontSize: 44, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>{number}</span>
          )}
        </div>
      ) : number ? (
        <div style={{ ...s.type, color: colors.strong, fontSize: Math.min(230, room * 0.44), lineHeight: 0.92, marginBottom: "auto" }}>{String(number).padStart(2, "0")}</div>
      ) : (
        <span style={{ width: 84, height: 12, borderRadius: 12, background: colors.block, flexShrink: 0, marginBottom: 8 }} />
      )}
      {p.imageUrl && number && <span style={{ height: 14, flexShrink: 0 }} />}
      {title && <FitText maxH={room * (p.imageUrl ? 0.3 : number ? 0.36 : 0.56)} max={p.imageUrl ? 58 : number ? 66 : 88} style={s.type}>{title}</FitText>}
      <Subtext color={colors.soft} size={22}>{sub}</Subtext>
    </Frame>
  )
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
        {title && <FitText maxH={head * (p.imageUrl ? 0.62 : showSub ? 0.62 : 0.94)} max={64} style={s.type}>{title}</FitText>}
        {showSub && !p.imageUrl && <Subtext color={colors.soft} size={19}>{sub}</Subtext>}
      </div>
      <FitText maxH={room - head - 16} max={rows.length > 4 ? 24 : 27} min={12} style={{ fontFamily: FLYER_FONT.sans, fontWeight: 700, lineHeight: 1.2, color: colors.ink }}>
        <div style={{ display: "flex", flexDirection: "column", gap: ".5em" }}>
          {rows.map((row, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: ".68em", background: colors.card, borderRadius: ".7em", padding: ".62em .74em" }}>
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
  const column = (side: SlideSide | undefined, bg: string, ink: string) => (
    <div style={{ flex: "1 1 0", minWidth: 0, background: bg, color: ink, borderRadius: ".95em", padding: "1.25em 1em", display: "flex", flexDirection: "column", gap: ".8em" }}>
      <div style={{ fontSize: "1.3em", fontWeight: 800, lineHeight: 1.1, letterSpacing: "-.02em", paddingRight: ".4em" }}>{side?.title}</div>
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
        {title && <FitText maxH={head * (p.imageUrl ? 0.62 : 0.96)} max={62} style={s.type}>{title}</FitText>}
      </div>
      <FitText maxH={room - head - 16} max={23} min={11} style={{ fontFamily: FLYER_FONT.sans, fontWeight: 600, textWrap: "wrap" }}>
        <div style={{ position: "relative", display: "flex", alignItems: "stretch", gap: ".7em" }}>
          {column(p.design.left, colors.card, colors.ink)}
          {column(p.design.right, colors.block, colors.onBlock)}
          <span style={{ position: "absolute", left: "50%", top: "1.05em", width: "2.3em", height: "2.3em", marginLeft: "-1.15em", borderRadius: "50%", background: colors.ink, color: colors.bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: ".78em", fontWeight: 800 }}>vs</span>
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
  const fact = palette(swipe && page && page.index % 2 === 0 ? "paper" : "accent", accent)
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
          <img src={p.imageUrl} alt="" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: top + slope, objectFit: "cover", objectPosition: "50% 25%", filter: "saturate(.35)" }} />
          <div style={{ position: "absolute", left: 0, top: 0, width: "100%", height: top + slope, background: `linear-gradient(to bottom, ${alpha(colors.bg, 0.74)}, ${alpha(colors.bg, 0.88)})` }} />
        </>
      )}
      <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
        <polygon points={`0,${top + slope} ${w},${top - slope} ${w},${h} 0,${h}`} fill={fact.bg} />
      </svg>
      <div style={{ position: "absolute", left: PAD, right: PAD, top: PAD + safe, height: HEADER, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        {tag ? <span style={{ ...tagText, color: PAPER, border: `2px solid ${alpha(PAPER, 0.34)}`, borderRadius: 100, padding: "9px 15px" }}>{tag}</span> : <span />}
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
        <div style={{ width: "100%", background: colors.block, borderRadius: "30px 30px 6px 30px", padding: "24px 28px" }}>
          <FitText maxH={room * 0.32} max={50} style={{ ...s.type, color: colors.onBlock }}>{filledLines(p.design.left?.items)[0] ?? ""}</FitText>
        </div>
      </div>
      <div style={{ alignSelf: "flex-start", width: "90%", display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}>
        <span style={label}>{name || "Our answer"}</span>
        <div style={{ width: "100%", background: answerBg, borderRadius: "30px 30px 30px 6px", padding: "24px 28px" }}>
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
      <div style={{ display: "flex", marginTop: -HEADER - GAP }}><Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={colors.ink} size={26} /></div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 18 }}>
        {title && <FitText maxH={room * (stacked ? 0.36 : 0.42)} max={stacked ? 74 : 86} style={s.type}>{title}</FitText>}
        <Subtext color={colors.soft} size={23}>{sub}</Subtext>
        {(button || website) && (
          <div style={{ width: "100%", display: "flex", ...(stacked ? { flexDirection: "column", alignItems: "flex-start" } : { alignItems: "center" }), gap: stacked ? 16 : 20, marginTop: 6 }}>
            {button && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 12, background: colors.block, color: colors.onBlock, borderRadius: 100, padding: "17px 26px", fontFamily: FLYER_FONT.sans, fontSize: 22, fontWeight: 800, lineHeight: 1, whiteSpace: "nowrap" }}>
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
