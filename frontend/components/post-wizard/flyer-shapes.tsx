import type { CSSProperties } from "react"
import { INK, PAPER, alpha, mix, readableOn, shiftHue } from "@/lib/flyer-color"
import type { SlidePage } from "@/components/post-wizard/flyer-layouts"

// Artwork behind the premium styles. A shape on the edge between two slides is
// drawn by both of them, so it joins up when the carousel is swiped. It stays
// within SEAM of the edge on both sides, because text begins right after that.
// Inline styles only, and no blur or masks: neither survives the PNG export.

export interface ShapesProps {
  w: number
  h: number
  accent: string
  bg: string
  ink: string
  strong: string
  page?: SlidePage
  /** Text covers this slide, so the shapes must stay faint */
  quiet?: boolean
}

const SEAM = 30
const layer: CSSProperties = { position: "absolute", inset: 0, overflow: "hidden" }

/** The edges this slide shares, with where each one sits and which pair it joins. */
const sharedEdges = (w: number, page?: SlidePage) => {
  if (!page?.swipe) return [{ x: w, pair: page?.index ?? 0 }]
  return [
    ...(page.index > 0 ? [{ x: 0, pair: page.index - 1 }] : []),
    ...(page.index < page.total - 1 ? [{ x: w, pair: page.index }] : []),
  ]
}

// ─── Aura: glowing light ──────────────────────────────────────────────────────
export function AuraShapes({ w, h, accent, page }: ShapesProps) {
  const glow = (x: number, y: number, r: number, color: string, a: number) =>
    `radial-gradient(circle ${r}px at ${x}px ${y}px, ${alpha(color, a)} 0%, ${alpha(color, a * 0.62)} 28%, ${alpha(color, a * 0.2)} 62%, ${alpha(color, 0)} 100%)`
  // Light has no edge to hide text, so it can spread over both slides
  const lights = sharedEdges(w, page).flatMap(({ x, pair }) => {
    const up = pair % 2 === 0
    return [
      glow(x, h * (up ? 0.16 : 0.62), 330, shiftHue(accent, up ? 34 : -34), 0.62),
      glow(x, h * (up ? 0.44 : 0.3), 250, accent, 0.6),
    ]
  })
  return (
    <div style={layer}>
      <div style={{ position: "absolute", inset: 0, background: [...lights, glow(w * 0.3, h * 1.06, 300, accent, 0.34)].join(", ") }} />
      {sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", left: x - 150, top: h * (pair % 2 === 0 ? 0.16 : 0.62) - 150, width: 300, height: 300, borderRadius: "50%", border: `1.5px solid ${alpha(PAPER, 0.16)}` }} />
      ))}
    </div>
  )
}

// ─── Luxe: one fine line running through the set ──────────────────────────────
export function LuxeShapes({ h, strong, page, quiet }: ShapesProps) {
  const inset = 15
  const line = `1.5px solid ${alpha(strong, 0.55)}`
  const isFirst = !page?.swipe || page.index === 0
  const isLast = !page?.swipe || page.index === page.total - 1
  return (
    <div style={layer}>
      <div style={{ position: "absolute", top: inset, bottom: inset, left: isFirst ? inset : -4, right: isLast ? inset : -4, border: line }} />
      {!quiet && [0, 1, 2].map((i) => (
        <span key={i} style={{ position: "absolute", right: 54 + i * 15, top: 112 + i * 15, width: 150 - i * 30, height: h * 0.3 - i * 15, borderRadius: "200px 200px 0 0", border: `1.5px solid ${alpha(strong, 0.5 - i * 0.12)}`, borderBottom: "none" }} />
      ))}
      {!quiet && <span style={{ position: "absolute", right: 40, top: 112 + h * 0.3, width: 178, height: 1.5, background: alpha(strong, 0.5) }} />}
    </div>
  )
}

// ─── Paper cut: layered shapes with a soft shadow ─────────────────────────────
const BLOBS = ["58% 42% 47% 53% / 46% 55% 45% 54%", "44% 56% 60% 40% / 55% 42% 58% 45%", "52% 48% 38% 62% / 40% 58% 42% 60%"]

export function CutoutShapes({ w, h, accent, bg, page, quiet }: ShapesProps) {
  const shape = (left: number, top: number, size: number, color: string, blob: number, turn: number): CSSProperties => ({
    position: "absolute", left, top, width: size, height: size * 0.92, background: color,
    borderRadius: BLOBS[blob % BLOBS.length], transform: `rotate(${turn}deg)`, boxShadow: `0 8px 0 ${alpha(INK, 0.08)}`,
  })
  const faint = (color: string) => (quiet ? mix(color, bg, 0.8) : color)
  // On its own colour a shape would vanish
  const main = bg === accent ? mix(accent, PAPER, 0.3) : accent
  const second = shiftHue(main, 38)
  const index = page?.index ?? 0
  return (
    <div style={layer}>
      <span style={shape(w - 262, h * 0.13, 222, faint(mix(second, PAPER, 0.45)), index, 14 + index * 40)} />
      <span style={shape(w - 206, h * 0.19, 146, faint(main), index + 1, -12 + index * 55)} />
      <span style={shape(w - 268, h * 0.34, 58, faint(second), index + 2, index * 30)} />
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={shape(x - SEAM, h * (pair % 2 === 0 ? 0.55 : 0.3), SEAM * 2, pair % 2 === 0 ? second : main, pair, pair * 30)} />
      ))}
    </div>
  )
}

/** The cover's half of the shape on the first seam. */
export const SeamDot = ({ w, h, accent }: { w: number; h: number; accent: string }) => (
  <span style={{ position: "absolute", left: w - SEAM, top: h * 0.55, width: SEAM * 2, height: SEAM * 1.84, background: shiftHue(accent, 38), borderRadius: BLOBS[0], boxShadow: `0 8px 0 ${alpha(INK, 0.08)}` }} />
)

// ─── Swiss: columns and one block of colour ───────────────────────────────────
export function SwissShapes({ w, h, accent, ink, page, quiet }: ShapesProps) {
  const pad = 36
  const column = (w - pad * 2) / 4
  return (
    <div style={layer}>
      {[0, 1, 2, 3, 4].map((i) => <span key={i} style={{ position: "absolute", left: pad + column * i, top: 0, bottom: 0, width: 1, background: alpha(ink, 0.1) }} />)}
      {sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", background: accent, left: x - (quiet ? 8 : column + pad), width: (quiet ? 8 : column + pad) + (page?.swipe ? 8 : 0), top: h * (pair % 2 === 0 ? 0.14 : 0.2), height: h * (pair % 2 === 0 ? 0.24 : 0.18) }} />
      ))}
    </div>
  )
}

// ─── Pop: a sticker on every seam ─────────────────────────────────────────────
export const Starburst = ({ size, color, points = 14, style }: { size: number; color: string; points?: number; style?: CSSProperties }) => {
  const path = Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 ? 38 : 48
    const a = (Math.PI * i) / points
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`
  }).join(" ")
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ position: "absolute", ...style }} aria-hidden="true">
      <polygon points={path} transform="translate(2.6 2.6)" fill={INK} />
      <polygon points={path} fill={color} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      {size > 90 && <path d="M50 30C52 43 57 48 70 50C57 52 52 57 50 70C48 57 43 52 30 50C43 48 48 43 50 30Z" fill={INK} />}
    </svg>
  )
}

/** Every slide of the set draws these, or a swipe shows half a sticker. */
export const PopSeams = ({ w, h, accent, page }: Pick<ShapesProps, "w" | "h" | "accent" | "page">) => (
  <>
    {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
      <Starburst key={pair} size={SEAM * 2} points={9} color={mix(shiftHue(accent, 160), PAPER, 0.25)} style={{ left: x - SEAM, top: h * (pair % 2 === 0 ? 0.55 : 0.38) }} />
    ))}
  </>
)

export function PopShapes({ w, h, accent, bg, ink, page, quiet }: ShapesProps) {
  // On its own colour the sticker would vanish
  const color = bg === accent ? PAPER : accent
  return (
    <div style={layer}>
      <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
        <path d={Array.from({ length: 12 }, (_, i) => `M${i * 49 + 1} 0V${h}`).join("") + Array.from({ length: Math.ceil(h / 49) }, (_, i) => `M0 ${i * 49 + 20}H${w}`).join("")} stroke={alpha(ink, 0.07)} strokeWidth={2} />
      </svg>
      {!quiet && <Starburst size={158} color={color} style={{ left: w - 200, top: h * 0.15, transform: `rotate(${(page?.index ?? 0) * 13}deg)` }} />}
      <PopSeams w={w} h={h} accent={accent} page={page} />
    </div>
  )
}

// ─── Glass: colour drifting behind frosted panels ─────────────────────────────
const isLight = (ink: string) => ink === INK

/** The three colours a glass flyer is lit with, soft on a light page and deep on a dark one. */
const glassLights = (accent: string, light: boolean) =>
  [accent, shiftHue(accent, 52), shiftHue(accent, -46)].map((c) => (light ? mix(c, PAPER, 0.42) : c))

export const Pane = ({ style, light = true }: { style: CSSProperties; light?: boolean }) => (
  <span style={{
    position: "absolute", background: `linear-gradient(135deg, ${alpha(PAPER, light ? 0.72 : 0.26)} 0%, ${alpha(PAPER, light ? 0.18 : 0.04)} 100%)`,
    border: `1.5px solid ${alpha(PAPER, light ? 0.85 : 0.28)}`, boxShadow: `0 18px 40px ${alpha(INK, 0.1)}`, ...style,
  }} />
)

export function GlassShapes({ w, h, accent, ink, page, quiet }: ShapesProps) {
  const light = isLight(ink)
  const [main, warm, cool] = glassLights(accent, light)
  const glow = (x: number, y: number, r: number, color: string, a: number) =>
    `radial-gradient(circle ${r}px at ${x}px ${y}px, ${alpha(color, a)} 0%, ${alpha(color, a * 0.7)} 34%, ${alpha(color, a * 0.22)} 68%, ${alpha(color, 0)} 100%)`
  const strength = light ? 0.95 : 0.46
  const lights = sharedEdges(w, page).flatMap(({ x, pair }) => {
    const up = pair % 2 === 0
    return [glow(x, h * (up ? 0.12 : 0.66), 330, up ? warm : cool, strength), glow(x, h * (up ? 0.6 : 0.2), 300, up ? main : warm, strength * 0.8)]
  })
  return (
    <div style={layer}>
      <div style={{ position: "absolute", inset: 0, background: [...lights, glow(w * 0.42, h * 1.02, 340, cool, strength * 0.7)].join(", ") }} />
      {!quiet && (
        <>
          <Pane light={light} style={{ right: 34, top: h * 0.17, width: 172, height: 172, borderRadius: "50%" }} />
          <Pane light={light} style={{ right: 150, top: h * 0.31, width: 78, height: 78, borderRadius: "50%" }} />
        </>
      )}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <Pane key={pair} light={light} style={{ left: x - SEAM, top: h * (pair % 2 === 0 ? 0.56 : 0.34), width: SEAM * 2, height: SEAM * 2, borderRadius: "50%", boxShadow: "none" }} />
      ))}
    </div>
  )
}

// ─── Soft: shapes pressed into and raised out of one surface ──────────────────
/** Light from the top left. `depth` is how far the shape stands out, in pixels. */
export const raised = (depth: number) => `${depth}px ${depth}px ${depth * 2.4}px ${alpha("#1b2436", 0.17)}, ${-depth}px ${-depth}px ${depth * 2.4}px ${alpha(PAPER, 0.95)}`
export const pressed = (depth: number) => `inset ${depth}px ${depth}px ${depth * 2}px ${alpha("#1b2436", 0.16)}, inset ${-depth}px ${-depth}px ${depth * 2}px ${alpha(PAPER, 0.95)}`

const ball = (accent: string): string =>
  `radial-gradient(circle at 34% 28%, ${mix(accent, PAPER, 0.62)} 0%, ${mix(accent, PAPER, 0.12)} 46%, ${mix(accent, INK, 0.16)} 100%)`

export function SoftShapes({ w, h, accent, bg, page, quiet }: ShapesProps) {
  const size = 184
  return (
    <div style={layer}>
      {!quiet && (
        <span style={{ position: "absolute", right: 38, top: h * 0.17, width: size, height: size, borderRadius: "50%", background: bg, boxShadow: raised(13) }}>
          <span style={{ position: "absolute", inset: 28, borderRadius: "50%", background: bg, boxShadow: pressed(8) }} />
          <span style={{ position: "absolute", inset: 62, borderRadius: "50%", background: ball(accent), boxShadow: `0 8px 16px ${alpha(accent, 0.35)}` }} />
        </span>
      )}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", left: x - SEAM + 6, top: h * (pair % 2 === 0 ? 0.56 : 0.36), width: SEAM * 2 - 12, height: SEAM * 2 - 12, borderRadius: "50%", background: ball(accent) }} />
      ))}
    </div>
  )
}

// ─── Minimal: one dot and one thin circle ─────────────────────────────────────
export function MinimalShapes({ w, h, accent, bg, ink, page, quiet }: ShapesProps) {
  const dot = bg === accent ? ink : accent
  return (
    <div style={layer}>
      {!quiet && <span style={{ position: "absolute", right: -70, top: h * 0.15, width: 250, height: 250, borderRadius: "50%", border: `1.5px solid ${alpha(ink, 0.22)}` }} />}
      {!quiet && <span style={{ position: "absolute", right: 160, top: h * 0.15 + 42, width: 22, height: 22, borderRadius: "50%", background: dot }} />}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", left: x - 11, top: h * (pair % 2 === 0 ? 0.5 : 0.3), width: 22, height: 22, borderRadius: "50%", background: dot }} />
      ))}
    </div>
  )
}

// ─── Bento: rounded tiles ─────────────────────────────────────────────────────
/** Matches the header, body and footer that Frame lays out over it. */
export function BentoShapes({ w, h, accent, bg, page, quiet }: ShapesProps) {
  const safe = h > w * 1.5 ? h * 0.09 : 0
  const fill = bg === accent ? mix(accent, readableOn(accent), 0.12) : PAPER
  const tile = (top: number, bottom: number): CSSProperties => ({ position: "absolute", left: 14, right: 14, top, bottom, background: fill, borderRadius: 26 })
  const foot = 14 + safe
  const second = shiftHue(accent, 46)
  return (
    <div style={layer}>
      <span style={{ ...tile(14 + safe, 0), bottom: "auto", height: 68 }} />
      <span style={tile(92 + safe, page?.swipe ? foot + 78 : foot)} />
      {page?.swipe && <span style={{ ...tile(0, foot), top: "auto", height: 68 }} />}
      {!quiet && (
        <div style={{ position: "absolute", right: 34, top: 112 + safe, width: 168, height: 148, borderRadius: 20, overflow: "hidden", background: mix(second, PAPER, 0.55) }}>
          {[0, 1, 2].map((i) => <span key={i} style={{ position: "absolute", left: "50%", bottom: 0, width: 140 - i * 44, height: 112 - i * 32, marginLeft: -(140 - i * 44) / 2, borderRadius: "100px 100px 0 0", background: [mix(second, PAPER, 0.25), second, INK][i] }} />)}
        </div>
      )}
    </div>
  )
}

// ─── Grid: fine lines and corner marks on a dark page ─────────────────────────
export const Corners = ({ color, size = 16, gap = -1 }: { color: string; size?: number; gap?: number }) => (
  <>
    {([["Top", "Left"], ["Top", "Right"], ["Bottom", "Left"], ["Bottom", "Right"]] as const).map(([y, x]) => (
      <span key={y + x} style={{ position: "absolute", [y.toLowerCase()]: gap, [x.toLowerCase()]: gap, width: size, height: size, [`border${y}`]: `2.5px solid ${color}`, [`border${x}`]: `2.5px solid ${color}` }} />
    ))}
  </>
)

export function GridShapes({ w, h, accent, bg, ink, strong, page, quiet }: ShapesProps) {
  const cell = 45
  const lines = Array.from({ length: Math.ceil(w / cell) }, (_, i) => `M${i * cell + 0.5} 0V${h}`).join("")
    + Array.from({ length: Math.ceil(h / cell) }, (_, i) => `M0 ${i * cell + 0.5}H${w}`).join("")
  const light = bg === accent ? PAPER : accent
  const lights = sharedEdges(w, page).map(({ x, pair }) => `radial-gradient(circle 360px at ${x}px ${h * (pair % 2 === 0 ? 0.2 : 0.7)}px, ${alpha(light, 0.34)} 0%, ${alpha(light, 0.12)} 45%, ${alpha(light, 0)} 100%)`)
  return (
    <div style={layer}>
      <div style={{ position: "absolute", inset: 0, background: lights.join(", ") }} />
      <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
        <path d={lines} stroke={alpha(ink, 0.075)} strokeWidth={1} />
      </svg>
      {!quiet && [0, 1, 2, 3].map((i) => (
        <span key={i} style={{ position: "absolute", right: 45 + i * 22.5, top: 135 + i * 22.5, width: 180 - i * 45, height: 180 - i * 45, border: `1.5px solid ${alpha(strong, 0.35 + i * 0.2)}`, background: i === 3 ? strong : "transparent" }} />
      ))}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", left: x - 9, top: Math.round(h * (pair % 2 === 0 ? 0.53 : 0.33) / cell) * cell - 9, width: 18, height: 18, background: strong }} />
      ))}
    </div>
  )
}

// ─── Retro: rainbow stripes bending round a corner ────────────────────────────
/** Four warm bands made from the brand's own colour. */
export const retroBands = (accent: string) => [mix(accent, INK, 0.45), accent, shiftHue(accent, 26), mix(shiftHue(accent, 48), PAPER, 0.35)]

export function RetroShapes({ w, h, accent, bg, page, quiet }: ShapesProps) {
  const bands = retroBands(accent)
  const step = 24
  const index = page?.index ?? 0
  const y = h * 0.13
  return (
    <div style={layer}>
      {!quiet && bands.map((color, i) => (
        <span key={i} style={{ position: "absolute", right: -60 + i * step, top: y - 10 + i * step, width: 280 - i * step * 2, height: 280 - i * step * 2, borderRadius: "50%", background: bg === accent && i === 1 ? PAPER : color }} />
      ))}
      {!quiet && <span style={{ position: "absolute", right: -60 + 4 * step, top: y - 10 + 4 * step, width: 280 - 8 * step, height: 280 - 8 * step, borderRadius: "50%", background: bg }} />}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", left: x - SEAM, top: h * (pair % 2 === 0 ? 0.56 : 0.4), width: SEAM * 2, height: SEAM * 2, borderRadius: "50%", background: bands[2], border: `9px solid ${bands[0]}`, transform: `rotate(${index}deg)` }} />
      ))}
    </div>
  )
}

/** Straight bands along the bottom of the cover. */
export const RetroStripes = ({ accent, height }: { accent: string; height: number }) => (
  <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height, display: "flex", flexDirection: "column" }}>
    {retroBands(accent).reverse().map((color) => <span key={color} style={{ flex: 1, background: color }} />)}
  </div>
)

// ─── Neon: glowing tubes in the dark ──────────────────────────────────────────
export const tube = (color: string, width = 3): CSSProperties => ({
  border: `${width}px solid ${mix(color, PAPER, 0.6)}`,
  boxShadow: `0 0 10px ${alpha(color, 0.95)}, 0 0 34px ${alpha(color, 0.6)}, inset 0 0 10px ${alpha(color, 0.8)}, inset 0 0 26px ${alpha(color, 0.35)}`,
})

export function NeonShapes({ w, h, accent, bg, page, quiet }: ShapesProps) {
  const main = bg === accent ? PAPER : accent
  const second = shiftHue(main, 130)
  return (
    <div style={layer}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(circle ${h * 0.6}px at 100% 20%, ${alpha(main, quiet ? 0.14 : 0.24)} 0%, ${alpha(main, 0)} 100%), radial-gradient(circle ${h * 0.5}px at 0% 100%, ${alpha(second, 0.14)} 0%, ${alpha(second, 0)} 100%)` }} />
      {!quiet && <span style={{ position: "absolute", right: 52, top: h * 0.18, width: 150, height: 150, borderRadius: "50%", ...tube(main, 4) }} />}
      {!quiet && <span style={{ position: "absolute", right: 140, top: h * 0.32, width: 74, height: 74, transform: "rotate(18deg)", borderRadius: 14, ...tube(second, 4) }} />}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <span key={pair} style={{ position: "absolute", left: x - 20, top: h * (pair % 2 === 0 ? 0.56 : 0.36), width: 40, height: 40, borderRadius: "50%", ...tube(pair % 2 === 0 ? second : main) }} />
      ))}
    </div>
  )
}

// ─── Scrapbook: tape, ruled paper and torn corners ────────────────────────────
export const Tape = ({ color, style }: { color: string; style?: CSSProperties }) => (
  <span style={{ position: "absolute", width: 116, height: 32, background: alpha(color, 0.82), borderLeft: `3px dashed ${alpha(PAPER, 0.75)}`, borderRight: `3px dashed ${alpha(PAPER, 0.75)}`, boxShadow: `0 2px 4px ${alpha(INK, 0.12)}`, ...style }} />
)

export function ScrapShapes({ w, h, accent, ink, page, quiet }: ShapesProps) {
  const index = page?.index ?? 0
  const lines = Array.from({ length: Math.ceil(h / 32) }, (_, i) => `M0 ${i * 32 + 14}H${w}`).join("")
  return (
    <div style={layer}>
      <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
        <path d={lines} stroke={alpha(ink, 0.08)} strokeWidth={1.5} />
      </svg>
      {!quiet && (
        <div style={{ position: "absolute", right: 46, top: h * 0.17, width: 166, height: 176, background: mix(accent, PAPER, 0.72), transform: `rotate(${index % 2 ? -6 : 7}deg)`, boxShadow: `0 10px 20px ${alpha(INK, 0.16)}` }}>
          <svg width={166} height={176} viewBox="0 0 166 176" aria-hidden="true">
            <path d="M34 116C52 60 68 60 74 92C80 124 92 124 100 88C106 62 122 66 132 92" fill="none" stroke={INK} strokeWidth={6} strokeLinecap="round" />
          </svg>
          <Tape color={accent} style={{ left: 26, top: -16, transform: "rotate(-4deg)" }} />
        </div>
      )}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <Tape key={pair} color={pair % 2 ? shiftHue(accent, 150) : accent} style={{ left: x - SEAM, width: SEAM * 2, top: h * (pair % 2 === 0 ? 0.57 : 0.38), border: "none", transform: `rotate(${pair % 2 ? 6 : -6}deg)` }} />
      ))}
    </div>
  )
}

// ─── Bauhaus: tiles of circles, quarters and triangles ────────────────────────
const TILES: ((s: number) => string)[] = [
  (s) => `M0 0H${s}A${s} ${s} 0 0 1 0 ${s}Z`,
  (s) => `M${s / 2} 0A${s / 2} ${s / 2} 0 1 1 ${s / 2 - 0.01} 0Z`,
  (s) => `M0 ${s}L${s} 0V${s}Z`,
  (s) => `M${s} ${s}H0A${s} ${s} 0 0 1 ${s} 0Z`,
  (s) => `M0 0H${s}A${s / 2} ${s / 2} 0 0 1 0 0ZM0 ${s / 2}H${s}A${s / 2} ${s / 2} 0 0 1 0 ${s / 2}Z`,
  (s) => `M0 0L${s} 0L${s / 2} ${s / 2}ZM0 ${s}L${s} ${s}L${s / 2} ${s / 2}Z`,
]

/** `seed` shifts the pattern, so no two slides carry the same one. */
export function BauhausTiles({ cols, rows, size, accent, seed = 0, style }: { cols: number; rows: number; size: number; accent: string; seed?: number; style?: CSSProperties }) {
  const colors = [accent, INK, mix(shiftHue(accent, 160), PAPER, 0.12), mix(accent, PAPER, 0.62), mix(shiftHue(accent, 40), PAPER, 0.15)]
  return (
    <svg width={cols * size} height={rows * size} viewBox={`0 0 ${cols * size} ${rows * size}`} style={{ position: "absolute", display: "block", ...style }} aria-hidden="true">
      {Array.from({ length: cols * rows }, (_, i) => {
        const n = i * 7 + Math.floor(i / cols) * 3 + seed * 5
        const back = colors[n % 5]
        const front = colors[(n + 2) % 5]
        return (
          <g key={i} transform={`translate(${(i % cols) * size} ${Math.floor(i / cols) * size})`}>
            <rect width={size + 0.5} height={size + 0.5} fill={back} />
            <path d={TILES[(n + (i % 3)) % TILES.length](size)} fill={front} />
          </g>
        )
      })}
    </svg>
  )
}

export function BauhausShapes({ w, h, accent, page, quiet }: ShapesProps) {
  const index = page?.index ?? 0
  return (
    <div style={layer}>
      {!quiet && <BauhausTiles cols={3} rows={3} size={72} accent={accent} seed={index} style={{ right: 0, top: 100 }} />}
      {page?.swipe && sharedEdges(w, page).map(({ x, pair }) => (
        <BauhausTiles key={pair} cols={1} rows={2} size={SEAM * 2 - 6} accent={accent} seed={pair + 2} style={{ left: x - SEAM + 3, top: h * (pair % 2 === 0 ? 0.55 : 0.52) }} />
      ))}
    </div>
  )
}
