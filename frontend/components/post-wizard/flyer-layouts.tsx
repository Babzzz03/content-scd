"use client"

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { FLYER_FONT } from "@/lib/flyer-fonts"
import { usePhotoInfo } from "@/lib/flyer-photo"
import { INK, PAPER, alpha, defaultHeadlineColor, legibleOn, mix, readableOn, shiftHue } from "@/lib/flyer-color"
import type { FlyerLayout, FlyerTemplate } from "@/lib/types"

// Inline styles only, on purpose: the export clones this markup outside the app
// tree, so nothing here may depend on Tailwind, theme variables or dark mode.
// Sizes are in base pixels (540 wide) and export at 2x.

export interface FlyerBrand {
  /** One headline font for every style, as a CSS family. Empty keeps each style's own. */
  font?: string
  /** Printed when there is no logo. Empty prints nothing: our name must never appear on a customer's flyer. */
  name: string
  /** Replaces the template's accent. Empty keeps the template's own. */
  color: string
  /** Shown on a closing slide, like "creedpay.co" */
  website: string
}

export const FlyerBrandContext = createContext<FlyerBrand>({ name: "", color: "", website: "" })

export interface SlidePage {
  index: number
  total: number
  /** Swiped as a set, so slides show progress. Pictures in a thread stand alone. */
  swipe: boolean
}

export interface LayoutProps {
  /** Where this picture sits in a set, or undefined when it stands alone */
  page?: SlidePage
  w: number
  h: number
  imageUrl?: string | null
  text: string
  subtext?: string
  template: FlyerTemplate
  fontFamily?: string
  headlineColor?: string
  accentColor?: string
  categoryLabel?: string
  logoUrl?: string | null
  hideTag?: boolean
  hideHeadline?: boolean
  hideSubtext?: boolean
  hideLogo?: boolean
}

const fill: CSSProperties = { position: "absolute", inset: 0 }

// ─── Shared helpers ───────────────────────────────────────────────────────────
export function resolve(p: LayoutProps) {
  const accent = p.accentColor ?? p.template.accentColor
  const tall = p.h > p.w * 1.5
  return {
    accent,
    // Instagram draws its header and reply bar over a story, and any template
    // can be used for one. Text stays inside this margin; photos still bleed.
    safe: tall ? p.h * 0.09 : 0,
    headline: p.headlineColor ?? defaultHeadlineColor(p.template.layout, accent),
    tag: p.hideTag ? "" : (p.categoryLabel ?? p.template.categoryLabel ?? ""),
    title: p.hideHeadline ? "" : p.text.trim(),
    sub: p.hideSubtext ? "" : (p.subtext ?? "").trim(),
    wide: p.w > p.h * 1.4,
    tall,
  }
}

const LINKING_WORDS = /^(a|an|the|and|or|but|of|to|in|on|at|for|from|with|by|is|are|your|my|our|their|too|not|no|vs|that|which|who|when|if|it|this|these|you|we|before|after|without|until|while|because|so|than|as|how|what|why)$/i

export function splitText(text: string): [string, string] {
  const words = text.split(/\s+/)
  let mid = Math.ceil(words.length / 2)
  // "Guessing / the size" reads better than "Guessing the / size"
  while (mid > 1 && LINKING_WORDS.test(words[mid - 1])) mid--
  while (mid < words.length && LINKING_WORDS.test(words[mid - 1])) mid++
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")]
}

/**
 * Largest font size at which the text fits `maxH`. Headlines are user-edited and
 * range from two words to a paragraph, so no fixed size works.
 * Writes to the DOM node directly so the export clone inherits the result.
 */
export function FitText({ maxH, max, min = 16, style, children }: { maxH: number; max: number; min?: number; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      // Forbid mid-word breaks while measuring, so a long word shrinks the text
      // instead of being chopped in half. Breaking is only the last resort.
      el.style.overflowWrap = "normal"
      el.style.maxHeight = "none"
      let lo = min
      let hi = max
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        el.style.fontSize = `${mid}px`
        if (el.offsetHeight <= maxH && el.scrollWidth <= el.clientWidth) lo = mid
        else hi = mid - 1
      }
      el.style.fontSize = `${lo}px`
      // A line that only just wraps may not wrap in the exported picture, which
      // leaves a gap there. If a slightly smaller size saves a line, use that.
      const height = el.offsetHeight
      el.style.fontSize = `${Math.floor(lo * 0.94)}px`
      if (el.offsetHeight > height * 0.8) el.style.fontSize = `${lo}px`
      el.style.overflowWrap = "anywhere"
      el.style.maxHeight = `${maxH}px`
    }
    fit()
    // Metrics change when the web font replaces the fallback.
    document.fonts.addEventListener("loadingdone", fit)
    return () => document.fonts.removeEventListener("loadingdone", fit)
  })

  return (
    // Tight line heights leave descenders outside the box, where overflow would
    // clip them. The padding makes room and the margin cancels it in the layout.
    <div ref={ref} style={{ width: "100%", overflow: "hidden", flexShrink: 0, textWrap: "balance", fontSynthesis: "none", ...style, paddingBottom: ".14em", marginBottom: "-.14em" }}>
      {children}
    </div>
  )
}

export function Subtext({ children, color, size = 17, style }: { children: string; color: string; size?: number; style?: CSSProperties }) {
  if (!children) return null
  return (
    <div style={{
      color, fontFamily: FLYER_FONT.sans, fontSize: size, fontWeight: 500, lineHeight: 1.42, flexShrink: 0,
      display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 3, overflow: "hidden", textWrap: "pretty", ...style,
    }}>
      {children}
    </div>
  )
}

export const tagText: CSSProperties = {
  fontFamily: FLYER_FONT.sans, fontSize: 13, fontWeight: 800, lineHeight: 1, letterSpacing: ".08em",
  textTransform: "uppercase", whiteSpace: "nowrap",
}

/**
 * Many logos are saved with a wide empty border, which makes them print tiny.
 * Null when there is nothing to trim or the pixels cannot be read.
 */
function trimMargins(img: HTMLImageElement): string | null {
  const scale = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.round(img.naturalWidth * scale)
  const h = Math.round(img.naturalHeight * scale)
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx || !w || !h) return null
  ctx.drawImage(img, 0, 0, w, h)
  try {
    const { data } = ctx.getImageData(0, 0, w, h)
    const isEmpty = (i: number) => data[i + 3] < 12 || (data[3] > 250 && [0, 1, 2].every((c) => Math.abs(data[i + c] - data[c]) < 14))
    let [left, top, right, bottom] = [w, h, -1, -1]
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isEmpty((y * w + x) * 4)) continue
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
    }
    const [tw, th] = [right - left + 1, bottom - top + 1]
    if (right < 0 || (tw > w * 0.96 && th > h * 0.96)) return null
    const out = document.createElement("canvas")
    out.width = tw
    out.height = th
    out.getContext("2d")?.drawImage(canvas, left, top, tw, th, 0, 0, tw, th)
    return out.toDataURL("image/png")
  } catch {
    // Cross-origin image: pixels are unreadable, so it is used as it is
    return null
  }
}

// White logos vanish on a white chip and dark ones on a dark chip, so look at
// the artwork itself before choosing what to put behind it. A logo saved with a
// background gets a chip of that colour, or it sits there like a sticker. A square logo is
// usually a symbol without the name, which few people would recognise alone.
function useLogoInfo(url?: string | null) {
  const [info, setInfo] = useState({ chip: PAPER, square: false, src: "" })
  useEffect(() => {
    if (!url) return
    let cancelled = false
    const img = new Image()
    img.onload = () => {
      const size = 32
      const src = trimMargins(img) ?? url
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = size
      const ctx = canvas.getContext("2d")
      if (!ctx || cancelled) return
      const square = img.naturalWidth < img.naturalHeight * 1.4
      ctx.drawImage(img, 0, 0, size, size)
      try {
        const { data } = ctx.getImageData(0, 0, size, size)
        const corners = [0, size - 1, size * (size - 1), size * size - 1].map((n) => [...data.slice(n * 4, n * 4 + 4)])
        const isFilled = corners.every((c) => c[3] > 250 && c.every((v, i) => Math.abs(v - corners[0][i]) < 14))
        if (isFilled) {
          const hex = corners[0].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")
          setInfo({ square, src, chip: `#${hex}` })
          return
        }
        let sum = 0
        let weight = 0
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3] / 255
          sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * a
          weight += a
        }
        setInfo({ square, src, chip: weight > 0 && sum / weight > 190 ? INK : PAPER })
      } catch {
        // Cross-origin image: pixels are unreadable, keep the white chip.
        setInfo({ square, src, chip: PAPER })
      }
    }
    img.src = url
    return () => { cancelled = true }
  }, [url])
  return info
}

export function Brand({ logoUrl, hidden, color, size = 15 }: { logoUrl?: string | null; hidden?: boolean; color: string; size?: number }) {
  const logo = useLogoInfo(logoUrl)
  const { name } = useContext(FlyerBrandContext)
  if (hidden || (!logoUrl && !name)) return null
  const label = (labelColor: string) => (
    <span style={{ color: labelColor, fontFamily: FLYER_FONT.sans, fontSize: size, fontWeight: 800, letterSpacing: "-.01em", lineHeight: 1, flexShrink: 0, whiteSpace: "nowrap", maxWidth: size * 12, overflow: "hidden", textOverflow: "ellipsis", paddingBlock: 2 }}>
      {name}
    </span>
  )
  if (!logoUrl) return label(color)
  const unit = size / 15
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7 * unit, flexShrink: 0, background: logo.chip, borderRadius: 9 * unit, padding: logo.square ? `${4 * unit}px ${name ? 10 * unit : 5 * unit}px ${4 * unit}px ${5 * unit}px` : `${6 * unit}px ${10 * unit}px` }}>
      <img src={logo.src || logoUrl} alt="" style={{ height: (logo.square ? 34 : 24) * unit, maxWidth: 104 * unit, width: "auto", objectFit: "contain", display: "block" }} />
      {logo.square && name && label(readableOn(logo.chip))}
    </div>
  )
}

export function Rings({ color, cx, cy, count = 9, step = 44, strokeWidth = 1.5 }: { color: string; cx: string; cy: string; count?: number; step?: number; strokeWidth?: number }) {
  return (
    <svg width="100%" height="100%" style={fill} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <circle key={i} cx={cx} cy={cy} r={(i + 1) * step} fill="none" stroke={color} strokeWidth={strokeWidth} opacity={1 - i / count} />
      ))}
    </svg>
  )
}

/**
 * The photo, or artwork built from the accent so a flyer without one still looks
 * finished. A photo with its background removed stands on that artwork.
 * `floor` is where the words begin, so they never cover the subject. `fade` melts
 * its lower edge into that colour, or the end of the photo shows as a straight line.
 */
export function Backdrop({ src, accent, filter, floor = 100, fade }: { src?: string | null; accent: string; filter?: string; floor?: number; fade?: string }) {
  const { isCutout, stance } = usePhotoInfo(src)
  if (src && !isCutout) {
    return <img src={src} alt="" style={{ ...fill, width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 30%", filter }} />
  }
  return (
    <>
      <Artwork accent={accent} isStage={!!src} />
      {src && <img src={src} alt="" style={{ position: "absolute", left: "7%", width: "86%", top: floor < 100 ? "12%" : "7%", height: `${floor - (floor < 100 ? 12 : 7)}%`, objectFit: "contain", objectPosition: stance, filter }} />}
      {src && fade && floor < 100 && <div style={{ ...fill, background: `linear-gradient(to top, ${fade} ${100 - floor + 1}%, ${alpha(fade, 0)} ${100 - floor + 24}%)` }} />}
    </>
  )
}

/** Brighter as a stage, because a dark subject would sink into the dark version. */
export function Artwork({ accent, isStage }: { accent: string; isStage?: boolean }) {
  return isStage ? (
    <div style={{ ...fill, background: `radial-gradient(circle at 50% 46%, ${mix(accent, PAPER, 0.58)} 0%, ${mix(accent, PAPER, 0.18)} 48%, ${mix(accent, INK, 0.2)} 100%)` }}>
      <Rings color={alpha(PAPER, 0.5)} cx="50%" cy="46%" />
    </div>
  ) : (
    <div style={{ ...fill, background: `radial-gradient(circle at 78% 18%, ${mix(accent, INK, 0.25)} 0%, ${mix(accent, INK, 0.68)} 42%, ${mix(accent, INK, 0.9)} 100%)` }}>
      <Rings color={alpha(mix(accent, PAPER, 0.4), 0.45)} cx="78%" cy="18%" />
    </div>
  )
}

/**
 * A photo in a shaped frame. A subject without background rises a little out of
 * the top of the frame. It is drawn twice for that: once cut to the frame, and
 * once for the upper part only, so its feet still follow the frame's corners.
 */
export function FramedPhoto({ src, accent, frame, style }: { src?: string | null; accent: string; frame?: CSSProperties; style?: CSSProperties }) {
  const { isCutout, stance } = usePhotoInfo(src)
  const rise = 9
  const visible = 50
  const subject = (height: string, top: string): CSSProperties => ({ position: "absolute", left: "6%", width: "88%", top, height, objectFit: "contain", objectPosition: stance })
  return (
    <div style={{ ...fill, ...style }}>
      <div style={{ ...fill, overflow: "hidden", ...frame }}>
        {src && isCutout ? (
          <>
            <Artwork accent={accent} isStage />
            <img src={src} alt="" style={subject(`${100 + rise}%`, `-${rise}%`)} />
          </>
        ) : <Backdrop src={src} accent={accent} />}
      </div>
      {src && isCutout && (
        <div style={{ position: "absolute", left: 0, right: 0, top: `-${rise}%`, height: `${visible + rise}%`, overflow: "hidden" }}>
          <img src={src} alt="" style={subject(`${((100 + rise) / (visible + rise)) * 100}%`, "0")} />
        </div>
      )}
    </div>
  )
}

const scrim = (from: number, strength = 0.94): CSSProperties => ({
  ...fill,
  background: `linear-gradient(to top, ${alpha(INK, strength)} 0%, ${alpha(INK, strength * 0.9)} ${from * 0.45}%, ${alpha(INK, strength * 0.5)} ${from * 0.75}%, ${alpha(INK, 0)} ${from}%)`,
})
const topScrim: CSSProperties = { ...fill, background: `linear-gradient(to bottom, ${alpha(INK, 0.72)} 0%, ${alpha(INK, 0.35)} 13%, ${alpha(INK, 0)} 28%)` }

// ─── 1. Breaking: newsroom cover ──────────────────────────────────────────────
function Breaking(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: INK }}>
      <Backdrop fade={INK} floor={wide ? 100 : 60} src={imageUrl} accent={accent} />
      <div style={topScrim} />
      <div style={scrim(wide ? 100 : 82, 0.96)} />
      <div style={{ position: "absolute", top: 28 + safe, right: 30 }}><Brand logoUrl={logoUrl} hidden={hideLogo} color={PAPER} /></div>
      <div style={{ position: "absolute", left: 30, right: 30, bottom: 32 + safe, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14 }}>
        {tag && (
          <div style={{ display: "flex", alignItems: "center", alignSelf: "stretch" }}>
            <span style={{ ...tagText, background: accent, color: readableOn(accent), padding: "9px 13px" }}>{tag}</span>
            <span style={{ flex: 1, height: 3, background: legibleOn(accent, INK, 3) }} />
          </div>
        )}
        {title && (
          <FitText maxH={h * (wide ? 0.42 : 0.36)} max={wide ? 62 : 86} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.condensed, fontWeight: 400, lineHeight: 1.1, textTransform: "uppercase" }}>
            {title}
          </FitText>
        )}
        <Subtext color="rgba(255,255,255,.86)">{sub}</Subtext>
      </div>
    </div>
  )
}

// ─── 2. Color pop: photo over a solid color panel ─────────────────────────────
const HALFTONE_ROWS = 7

// A real SVG shape rather than a masked pattern, because CSS masks do not
// survive PNG export everywhere. One path, not a circle per dot: the exporter
// copies every computed style of every node, so hundreds of circles are slow.
function Halftone({ w, color }: { w: number; color: string }) {
  const gap = 13.5
  const cols = Math.ceil(w / gap) + 1
  let d = ""
  for (let row = 0; row < HALFTONE_ROWS; row++) {
    // The last rows overlap completely, so the dots melt into the panel.
    const r = ((row + 1) / HALFTONE_ROWS) * gap * 0.7
    for (let col = 0; col < cols; col++) {
      const x = col * gap + (row % 2 ? gap / 2 : 0)
      d += `M${(x - r).toFixed(1)} ${((row + 0.5) * gap).toFixed(1)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`
    }
  }
  return (
    <svg width={w} height={HALFTONE_ROWS * gap} style={{ position: "absolute", left: 0, bottom: -gap / 2, display: "block" }} aria-hidden="true">
      <path d={d} fill={color} />
    </svg>
  )
}

function ColorPop(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const onAccent = readableOn(accent)
  const photoW = wide ? w * 0.42 : w
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: accent, display: "flex", flexDirection: wide ? "row-reverse" : "column" }}>
      <div style={{ position: "relative", overflow: "hidden", flex: wide ? `0 0 ${photoW}px` : "1 1 0", minHeight: 0 }}>
        <Backdrop src={imageUrl} accent={accent} />
        {!wide && <Halftone w={w} color={accent} />}
      </div>
      <div style={{ position: "relative", flex: wide ? "1 1 0" : "0 0 auto", minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 14, marginTop: wide ? 0 : -1, padding: wide ? 30 : `16px 30px ${28 + safe}px` }}>
        {tag && <span style={{ ...tagText, alignSelf: "flex-start", background: onAccent, color: readableOn(onAccent), borderRadius: 100, padding: "9px 15px" }}>{tag}</span>}
        {title && (
          <FitText maxH={h * (wide ? 0.44 : 0.32)} max={wide ? 46 : 64} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.grotesque, fontWeight: 800, lineHeight: 1.02, letterSpacing: "-.03em" }}>
            {title}
          </FitText>
        )}
        {(sub || !hideLogo) && (
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24 }}>
            <Subtext color={onAccent} size={16} style={{ flexShrink: 1 }}>{sub}</Subtext>
            <Brand logoUrl={logoUrl} hidden={hideLogo} color={onAccent} />
          </div>
        )}
      </div>
    </div>
  )
}

// ─── 3. Editorial: magazine page ──────────────────────────────────────────────
function Editorial(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const rule = <div style={{ height: 1.5, background: INK, flexShrink: 0 }} />
  const masthead = (tag || !hideLogo) && (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 20, flexShrink: 0 }}>
      <span style={{ ...tagText, color: legibleOn(accent, PAPER) }}>{tag}</span>
      <Brand logoUrl={logoUrl} hidden={hideLogo} color={INK} />
    </div>
  )
  const photo = (
    <div style={{ position: "relative", overflow: "hidden", flex: "1 1 0", minHeight: 0, minWidth: 0 }}>
      <Backdrop src={imageUrl} accent={accent} />
    </div>
  )
  const copy = (
    <>
      {title && (
        <FitText maxH={h * (wide ? 0.5 : 0.3)} max={wide ? 50 : 66} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.serif, fontWeight: 400, lineHeight: 1.03, letterSpacing: "-.015em" }}>
          {title}
        </FitText>
      )}
      <Subtext color="#4a4f5a" size={16}>{sub}</Subtext>
    </>
  )
  return (
    <div style={{ width: w, height: h, overflow: "hidden", background: PAPER, padding: `${28 + safe}px 28px`, display: "flex", flexDirection: "column", gap: 14 }}>
      {masthead}
      {rule}
      {wide ? (
        <div style={{ flex: "1 1 0", minHeight: 0, display: "flex", gap: 26 }}>
          <div style={{ flex: "1.25 1 0", minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 12 }}>{copy}</div>
          {photo}
        </div>
      ) : (
        <>{photo}{copy}</>
      )}
    </div>
  )
}

// ─── 4. Impact: framed poster with two-tier headline ──────────────────────────
function Impact(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const [first, second] = splitText(title)
  const frame = 14
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: INK }}>
      <Backdrop fade={INK} floor={wide ? 100 : 60} src={imageUrl} accent={accent} />
      <div style={topScrim} />
      <div style={scrim(wide ? 105 : 88, 0.95)} />
      <div style={{ ...fill, border: `${frame}px solid ${accent}` }} />
      {tag && <span style={{ ...tagText, position: "absolute", top: safe, left: 0, background: accent, color: readableOn(accent), padding: "19px 22px 16px 24px" }}>{tag}</span>}
      <div style={{ position: "absolute", top: 34 + safe, right: 36 }}><Brand logoUrl={logoUrl} hidden={hideLogo} color={PAPER} /></div>
      <div style={{ position: "absolute", left: 38, right: 38, bottom: 38 + safe, display: "flex", flexDirection: "column", gap: 12 }}>
        {title && (
          <FitText maxH={h * (wide ? 0.5 : 0.42)} max={wide ? 52 : 70} style={{ fontFamily: fontFamily ?? FLYER_FONT.wide, fontStretch: "112%", letterSpacing: "-.035em" }}>
            <div style={{ color: legibleOn(accent, INK), fontWeight: 900, lineHeight: 0.98 }}>{first}</div>
            {second && <div style={{ color: headline, fontSize: ".56em", fontWeight: 700, lineHeight: 1.12, letterSpacing: "-.02em", marginTop: ".28em" }}>{second}</div>}
          </FitText>
        )}
        <Subtext color="rgba(255,255,255,.84)" size={16}>{sub}</Subtext>
      </div>
    </div>
  )
}

// ─── 5. Dramatic: film poster ─────────────────────────────────────────────────
function Dramatic(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const deep = mix(accent, INK, 0.82)
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: deep }}>
      <Backdrop fade={deep} floor={wide ? 100 : 62} src={imageUrl} accent={accent} filter="saturate(.55) contrast(1.08)" />
      {/* The tint gathers at the edges and leaves the middle clear, so a face
          keeps its natural skin tone. */}
      <div style={{ ...fill, background: `radial-gradient(ellipse 78% 62% at 50% 34%, ${alpha(accent, 0)} 38%, ${alpha(mix(accent, INK, 0.35), 0.62)} 100%)` }} />
      <div style={{ ...fill, background: `linear-gradient(to bottom, ${alpha(deep, 0.75)} 0%, ${alpha(deep, 0)} 24%)` }} />
      <div style={{ ...fill, background: `linear-gradient(to top, ${deep} 0%, ${alpha(deep, 0.95)} ${wide ? 40 : 28}%, ${alpha(deep, 0.6)} ${wide ? 65 : 46}%, ${alpha(deep, 0)} ${wide ? 100 : 68}%)` }} />
      <div style={{ position: "absolute", top: 32 + safe, left: 0, right: 0, display: "flex", justifyContent: "center" }}><Brand logoUrl={logoUrl} hidden={hideLogo} color={PAPER} /></div>
      <div style={{ position: "absolute", left: 38, right: 38, bottom: 38 + safe, display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
        {tag && (
          <div style={{ display: "flex", alignItems: "center", gap: 14, alignSelf: "stretch" }}>
            <span style={{ flex: 1, height: 1.5, background: alpha(PAPER, 0.4) }} />
            <span style={{ ...tagText, color: PAPER }}>{tag}</span>
            <span style={{ flex: 1, height: 1.5, background: alpha(PAPER, 0.4) }} />
          </div>
        )}
        {title && (
          <FitText maxH={h * (wide ? 0.42 : 0.32)} max={wide ? 50 : 66} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.display, fontWeight: 400, lineHeight: 1.06, letterSpacing: "-.01em" }}>
            {title}
          </FitText>
        )}
        <Subtext color="rgba(255,255,255,.84)" size={16}>{sub}</Subtext>
      </div>
    </div>
  )
}

// ─── 6. Badge: photo with a floating card ─────────────────────────────────────
function BadgeCard(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const inset = 22
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: INK }}>
      <Backdrop floor={wide ? 100 : 64} src={imageUrl} accent={accent} />
      <div style={{ position: "absolute", left: inset, bottom: inset + safe, right: wide ? "auto" : inset, width: wide ? w * 0.58 : undefined, background: PAPER, borderRadius: 24, padding: tag ? "38px 28px 24px" : "28px 28px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
        {tag && <span style={{ ...tagText, position: "absolute", top: -19, left: 24, fontSize: 14, background: accent, color: readableOn(accent), borderRadius: 100, padding: "12px 19px" }}>{tag}</span>}
        {title && (
          <FitText maxH={h * (wide ? 0.36 : 0.27)} max={wide ? 38 : 50} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.sans, fontWeight: 800, lineHeight: 1.08, letterSpacing: "-.035em" }}>
            {title}
          </FitText>
        )}
        <Subtext color="#4a4f5a" size={16}>{sub}</Subtext>
        {!hideLogo && (
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 4 }}>
            <Brand logoUrl={logoUrl} color={INK} />
            <span style={{ flex: 1, height: 4, borderRadius: 4, background: accent }} />
          </div>
        )}
      </div>
    </div>
  )
}

// ─── 7. Gradient: type only ───────────────────────────────────────────────────
function GradientFlow(p: LayoutProps) {
  const { w, h, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const base = mix(accent, INK, 0.62)
  const warm = shiftHue(accent, 105)
  const cool = shiftHue(accent, -45)
  const blob = (color: string, x: number, y: number, size: number, a: number) =>
    `radial-gradient(circle at ${x}% ${y}%, ${alpha(color, a)} 0%, ${alpha(color, a * 0.45)} ${size * 0.5}%, ${alpha(color, 0)} ${size}%)`
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: base }}>
      <div style={{ ...fill, background: [blob(warm, 104, 2, 52, 0.95), blob(cool, 62, -8, 62, 0.75), blob(accent, 8, 38, 78, 0.85)].join(", ") }} />
      <Rings color={alpha(PAPER, 0.42)} cx="100%" cy="0%" count={11} step={wide ? 30 : 38} strokeWidth={1.25} />
      <div style={scrim(75, 0.5)} />
      <div style={{ ...fill, padding: `${34 + safe}px 34px`, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex" }}><Brand logoUrl={logoUrl} hidden={hideLogo} color={PAPER} size={17} /></div>
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16 }}>
          {tag && <span style={{ ...tagText, color: PAPER, border: `1.5px solid ${alpha(PAPER, 0.7)}`, borderRadius: 100, padding: "8px 14px" }}>{tag}</span>}
          {title && (
            <FitText maxH={h * (wide ? 0.36 : 0.5)} max={wide ? 54 : 82} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.grotesque, fontWeight: 700, lineHeight: 1, letterSpacing: "-.04em" }}>
              {title}
            </FitText>
          )}
          <Subtext color="rgba(255,255,255,.9)" size={18}>{sub}</Subtext>
        </div>
      </div>
    </div>
  )
}

// ─── 8. Story: highlighted caption lines ──────────────────────────────────────
function Story(p: LayoutProps) {
  const { w, h, imageUrl, fontFamily, logoUrl, hideLogo } = p
  const { accent, headline, tag, title, sub, wide, tall } = resolve(p)
  // Built for stories, so it keeps a more generous margin than `safe`.
  const top = tall ? h * 0.14 : 30
  const bottom = tall ? h * 0.19 : 34
  return (
    <div style={{ width: w, height: h, position: "relative", overflow: "hidden", background: INK }}>
      <Backdrop fade={INK} floor={wide ? 100 : tall ? 42 : 62} src={imageUrl} accent={accent} />
      <div style={{ ...fill, background: `linear-gradient(to bottom, ${alpha(INK, 0.66)} 0%, ${alpha(INK, 0.38)} 20%, ${alpha(INK, 0)} 36%)` }} />
      <div style={scrim(wide ? 100 : 72, 0.88)} />
      <div style={{ position: "absolute", top, left: 32, right: 32, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        {tag ? (
          <span style={{ ...tagText, color: PAPER, display: "flex", alignItems: "center", gap: 9, fontSize: 14 }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: legibleOn(accent, INK, 3) }} />{tag}
          </span>
        ) : <span />}
        <Brand logoUrl={logoUrl} hidden={hideLogo} color={PAPER} />
      </div>
      <div style={{ position: "absolute", left: 32, right: 32, bottom, display: "flex", flexDirection: "column", gap: 18 }}>
        {title && (
          <FitText maxH={h * (wide ? 0.48 : 0.4)} max={wide ? 46 : tall ? 72 : 60} style={{ color: headline, fontFamily: fontFamily ?? FLYER_FONT.grotesque, fontWeight: 800, lineHeight: 1.24, letterSpacing: "-.03em" }}>
            <span style={{ background: accent, padding: ".04em .2em .08em", borderRadius: ".12em", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>{title}</span>
          </FitText>
        )}
        <Subtext color={PAPER} size={tall ? 20 : 17}>{sub}</Subtext>
      </div>
    </div>
  )
}

/** The photo templates. The covers in flyer-covers.tsx complete the set. */
export const PHOTO_LAYOUTS = {
  "breaking":      Breaking,
  "color-pop":     ColorPop,
  "editorial":     Editorial,
  "impact":        Impact,
  "dramatic":      Dramatic,
  "badge":         BadgeCard,
  "gradient-text": GradientFlow,
  "story":         Story,
} satisfies Partial<Record<FlyerLayout, React.ComponentType<LayoutProps>>>
