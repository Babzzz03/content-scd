import type { FlyerLayout } from "@/lib/types"

export const INK = "#0b0c0f"
export const PAPER = "#ffffff"

type RGB = [number, number, number]

// Accents come from <input type="color"> or a template, so always #rgb/#rrggbb.
const toRgb = (hex: string): RGB => {
  const raw = hex.replace("#", "")
  const full = raw.length === 3 ? raw.replace(/./g, "$&$&") : raw
  const n = parseInt(full, 16)
  return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const alpha = (hex: string, a: number) => `rgba(${toRgb(hex).join(",")},${a})`

/** Blend `amount` (0 to 1) of `b` into `a`. */
export const mix = (a: string, b: string, amount: number) => {
  const [x, y] = [toRgb(a), toRgb(b)]
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * amount).toString(16).padStart(2, "0")).join("")
}

const luminance = (hex: string) => {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Ink or white, whichever reads better on `bg`. Users can pick any accent. */
export const readableOn = (bg: string) => (contrast(bg, INK) >= contrast(bg, PAPER) ? INK : PAPER)

/** Nudge `color` toward ink or white until it is legible as text on `bg`. */
export const legibleOn = (color: string, bg: string, ratio = 4.5) => {
  const target = readableOn(bg)
  for (let t = 0; t < 1; t += 0.1) {
    const candidate = mix(color, target, t)
    if (contrast(candidate, bg) >= ratio) return candidate
  }
  return target
}

export const shiftHue = (hex: string, degrees: number) => {
  const [r, g, b] = toRgb(hex).map((v) => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  const l = (max + min) / 2
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const base = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const h = (base * 60 + degrees + 720) % 360
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return "#" + [channel(0), channel(8), channel(4)].map((v) => v.toString(16).padStart(2, "0")).join("")
}

/** Headline color a layout uses until the user overrides it. */
export const defaultHeadlineColor = (layout: FlyerLayout, accent: string) => {
  if (layout === "color-pop" || layout === "story" || layout === "bento") return readableOn(accent)
  if (["editorial", "badge", "swiss", "cutout", "pop", "soft", "minimal", "glass", "retro", "scrap", "bauhaus"].includes(layout)) return INK
  return PAPER
}
