/**
 * BrandLook
 *
 * Finds a business's logo and colours on its own website, so its flyers look
 * like the brand from the first post. Everything here is a suggestion the user
 * confirms on the Brand Voice page, so a site that gives nothing is not an error.
 */
const { fetchFile, attributes } = require('./brandWebsite.service')
const logger = require('../utils/logger')

const MAX_LOGO_BYTES = 1.5 * 1024 * 1024
const MAX_CSS_BYTES = 1024 * 1024
const MAX_STYLESHEETS = 3
const MAX_LOGO_TRIES = 4
const MAX_COLORS = 5

const LOGO_TYPES = /^image\/(png|jpe?g|webp|svg\+xml)$/

// ─── Logo ─────────────────────────────────────────────────────────────────────

/** Next.js serves images through a resizer. The original is sharper. */
const originalImage = (src, base) => {
  const url = new URL(src, base)
  const inner = /\/_next\/image$/.test(url.pathname) && url.searchParams.get('url')
  return inner ? new URL(inner, base) : url
}

const structuredLogos = (html) => {
  const found = []
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data
    try { data = JSON.parse(body.trim()) } catch { continue }
    for (const node of [data].flat().flatMap((d) => d?.['@graph'] || d)) {
      const logo = node?.logo?.url || node?.logo
      if (typeof logo === 'string') found.push(logo)
    }
  }
  return found
}

// Review widgets, payment badges and "as seen in" rows all carry logos too
const NOT_OURS = /partner|client|sponsor|award|press|featured|payment|visa|master-?card|verve|paypal|stripe|paystack|flutterwave|google|facebook|instagram|twitter|whatsapp|tiktok|youtube|linkedin|telegram|trust-?pilot|tripadvisor|app-?store|play-?store|powered/i

/** Best guesses first. A site's logo wall of partners and card brands must not win. */
const findLogos = (html, base) => {
  const images = [...html.matchAll(/<img\b[^>]*>/gi)].map(([tag]) => attributes(tag))
    .filter((a) => {
      const hint = [a.src, a['data-src'], a.alt, a.class, a.id].join(' ')
      return /logo|brand/i.test(hint) && !NOT_OURS.test(hint)
    })
    .map((a) => (a['data-src'] || a.src))

  const icons = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attributes(tag))
    .filter((a) => /icon/i.test(a.rel || '') && !/mask/i.test(a.rel) && a.href && !/\.ico(\?|$)/i.test(a.href))
    .map((a) => ({ href: a.href, size: /\.svg/i.test(a.href) ? 1000 : parseInt(a.sizes, 10) || (/apple/i.test(a.rel) ? 180 : 0) }))
    .filter((i) => i.size >= 96)
    .sort((a, b) => b.size - a.size)
    .map((i) => i.href)

  const urls = []
  for (const src of [...structuredLogos(html), ...images.slice(0, 2), ...icons]) {
    try {
      const { href, protocol } = originalImage(src, base)
      if (/^https?:$/.test(protocol) && !urls.includes(href)) urls.push(href)
    } catch { /* not an address */ }
  }
  return urls.slice(0, MAX_LOGO_TRIES)
}

const readLogo = async (html, base) => {
  for (const href of findLogos(html, base)) {
    try {
      const { data, type } = await fetchFile(new URL(href), { maxBytes: MAX_LOGO_BYTES, accept: 'image/*' })
      if (LOGO_TYPES.test(type) && data.length > 100) return `data:${type};base64,${data.toString('base64')}`
    } catch (err) {
      logger.info('brandLook: skipped a logo', { code: err.code, status: err.response?.status })
    }
  }
  return null
}

// ─── Colours ──────────────────────────────────────────────────────────────────

const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

const hslToHex = (h, s, l) => {
  const channel = (n) => {
    const k = (n + h / 30) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return toHex([channel(0), channel(8), channel(4)])
}

/** Reads #abc, #aabbcc, rgb(), hsl() and the bare "221 83% 53%" that shadcn sites use. */
const parseColor = (value) => {
  const v = String(value).trim().toLowerCase()
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})\b/)?.[1]
  if (hex) return `#${hex.length === 3 ? hex.replace(/./g, '$&$&') : hex}`
  const n = (v.match(/-?[\d.]+/g) || []).map(Number)
  if (/^rgb/.test(v) && n.length >= 3) return toHex(n.slice(0, 3))
  if (/^(hsla?\()?\s*[\d.]+(deg)?[\s,]+[\d.]+%[\s,]+[\d.]+%/.test(v)) return hslToHex(n[0] % 360, n[1] / 100, n[2] / 100)
  return null
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** Greys, near blacks and near whites are page furniture, not the brand. */
const isBrandColor = (hex) => {
  const rgb = channels(hex)
  const max = Math.max(...rgb) / 255
  const min = Math.min(...rgb) / 255
  const light = (max + min) / 2
  const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(2 * light - 1))
  return saturation > 0.3 && light > 0.2 && light < 0.8
}

const isClose = (a, b) => {
  const [x, y] = [channels(a), channels(b)]
  return x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0) < 60
}

// Every WordPress and Webflow site carries these, whatever its brand
const BUILDER_COLORS = new Set([
  '#cf2e2e', '#ff6900', '#fcb900', '#7bdcb5', '#00d084', '#8ed1fc', '#0693e3', '#9b51e0', '#f78da7',
  '#007cba', '#006ba1', '#005a87', '#dc3232', '#7a00df', '#3898ec', '#2895f7',
])

/**
 * Named brand colours first, then the ones the site uses most. Only a named one
 * is sure enough to be `main`: the commonest colour is often an error red.
 */
const findColors = (css, themeColor) => {
  const named = [...css.matchAll(/--[a-z0-9-]*?(brand|primary|accent)(?:-?(?:color|500|600))?\s*:\s*([^;}]{3,60})/gi)]
    .sort((a, b) => /accent/i.test(a[1]) - /accent/i.test(b[1]))
    .map((m) => parseColor(m[2]))

  const counts = new Map()
  for (const [value] of css.matchAll(/#[0-9a-f]{6}\b/gi)) {
    counts.set(value.toLowerCase(), (counts.get(value.toLowerCase()) || 0) + 1)
  }
  const common = [...counts].sort((a, b) => b[1] - a[1]).map(([hex]) => hex)

  const declared = [...named, themeColor && parseColor(themeColor)]
  const usable = (hex) => hex && isBrandColor(hex) && !BUILDER_COLORS.has(hex)
  const picked = []
  for (const hex of [...declared, ...common]) {
    if (usable(hex) && !picked.some((p) => isClose(p, hex))) picked.push(hex)
    if (picked.length === MAX_COLORS) break
  }
  return { main: declared.find(usable) || null, colors: picked }
}

const readStyles = async (html, base) => {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attributes(tag))
    .filter((a) => /stylesheet/i.test(a.rel || '') && a.href && !/fonts\.googleapis/.test(a.href))
    .slice(0, MAX_STYLESHEETS)
  const sheets = await Promise.allSettled(links.map(async ({ href }) => {
    const { data, type } = await fetchFile(new URL(href, base), { maxBytes: MAX_CSS_BYTES, accept: 'text/css' })
    return /css/.test(type) ? data.toString('utf8') : ''
  }))
  const inline = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1])
  const css = [...inline, ...sheets.map((s) => s.value || '')].join('\n')
  const theme = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => attributes(tag)).find((a) => a.name === 'theme-color')
  return { ...findColors(css, theme?.content), ...findDesign(html, css) }
}

// ─── Design style ─────────────────────────────────────────────────────────────

// Keep in step with FLYER_LOOKS in frontend/lib/flyer-style.ts and FLYER_FONTS in frontend/lib/flyer-fonts.ts
const FLYER_LOOKS = ['glass', 'soft', 'clean', 'elegant', 'bold', 'tech']
const FLYER_FONTS = ['condensed', 'wide', 'grotesque', 'display', 'serif', 'sans', 'mono']

/** Our closest font for the ones websites use most. Anything unknown keeps the flyer's own font. */
const FONT_KINDS = [
  ['mono', /mono\b|courier|space ?mono|fira ?code/],
  ['condensed', /anton|bebas|oswald|league ?gothic|condensed|teko|fjalla/],
  ['display', /playfair|abril|dm ?serif|bodoni|didot|yeseva|gloock|prata/],
  ['serif', /cormorant|lora|merriweather|garamond|georgia|fraunces|instrument ?serif|libre ?baskerville|crimson|tiempos|canela|marcellus|cinzel|newsreader|spectral/],
  ['grotesque', /bricolage|space ?grotesk|syne|clash|familjen|darker ?grotesque|unbounded/],
  ['wide', /archivo|helvetica|neue ?haas|work ?sans|public ?sans|\binter\b|geist/],
  ['sans', /poppins|montserrat|jakarta|dm ?sans|nunito|outfit|manrope|urbanist|quicksand|raleway|figtree|sora|lexend|rubik|satoshi|gilroy/],
]
const fontKind = (name = '') => FONT_KINDS.find(([, pattern]) => pattern.test(name.toLowerCase()))?.[0] || ''

const ICON_FONTS = /awesome|icon|material|symbol|emoji|swiper|slick|woocommerce|fallback|dashicons|star/i

/** The heading font when the stylesheet says so, or else the first font the site loads. */
const findFont = (html, css) => {
  const heading = [...css.matchAll(/(?:^|[},\s])h[12]\b[^{}]*\{[^}]*?font-family\s*:\s*([^;}]+)/gi)].map((m) => m[1])
  const named = [...css.matchAll(/--[a-z0-9-]*?font[a-z0-9-]*?(?:head|title|display)[a-z0-9-]*\s*:\s*([^;}]+)/gi)].map((m) => m[1])
  const loaded = [
    ...[...css.matchAll(/@font-face\s*\{[^}]*?font-family\s*:\s*([^;}]+)/gi)].map((m) => m[1]),
    ...[...html.matchAll(/fonts\.googleapis\.com\/css2?\?([^"'\s>]+)/gi)].flatMap((m) => [...m[1].matchAll(/family=([^:&]+)/g)].map((f) => f[1].replace(/\+/g, ' '))),
  ]
  return [...named, ...heading, ...loaded].filter((name) => !ICON_FONTS.test(name)).map(fontKind).find(Boolean) || ''
}

/**
 * Which flyer look matches how the site itself is designed. Each clue is weak
 * alone, because every template ships unused styles, so two must agree. Empty
 * when nothing stands out, and the kind of business decides instead.
 */
const findDesign = (html, css) => {
  const font = findFont(html, css)
  const count = (pattern) => (css.match(pattern) || []).length
  const page = css.match(/(?:^|[},\s])(?:body|:root|html)\b[^{}]*\{[^}]*?background(?:-color)?\s*:\s*([^;}]+)/i)?.[1]
  const base = page && parseColor(page)
  const isDark = !!base && channels(base).every((v) => v < 60)
  const radii = [...css.matchAll(/border-radius\s*:\s*([\d.]+)(px|rem)/gi)].map((m) => Number(m[1]) * (m[2].toLowerCase() === 'rem' ? 16 : 1)).filter((r) => r < 100)
  const share = (test) => (radii.length < 6 ? 0 : radii.filter(test).length / radii.length)

  const scores = {
    glass: Math.min(count(/backdrop-filter\s*:\s*[^;}]*blur/gi), 3) * 0.7 + (count(/(?:radial|conic)-gradient\(/gi) > 2 ? 0.8 : 0),
    // A light shadow up and to the left is what makes a shape look raised
    soft: (count(/box-shadow\s*:[^;}]*-\d+px\s+-\d+px\s+\d+px[^;}]*(?:#fff|255\s*,\s*255\s*,\s*255)/gi) > 1 ? 2.5 : 0) + (share((r) => r >= 18) > 0.4 ? 1 : 0),
    clean: (share((r) => r <= 4) > 0.75 ? 1 : 0) + (font === 'wide' ? 0.7 : 0),
    elegant: ['serif', 'display'].includes(font) ? 2.2 : 0,
    bold: (font === 'condensed' ? 2 : 0) + (count(/box-shadow\s*:\s*-?\d+px\s+-?\d+px\s+0(?:px)?\s+(?:0(?:px)?\s+)?(?:#000|#111|black|rgb\(0)/gi) > 1 ? 2 : 0),
    tech: (font === 'mono' ? 1.6 : 0) + (isDark ? 1.4 : 0),
  }
  const [[look, best]] = Object.entries(scores).sort((a, b) => b[1] - a[1])
  return { look: best >= 2 ? look : '', font }
}

/** @returns {Promise<{ logo: string|null, main: string|null, colors: string[], look: string, font: string }>} logo as a data URL */
const readBrandLook = async ({ html, url }) => {
  const [logo, styles] = await Promise.all([
    readLogo(html, url),
    readStyles(html, url).catch(() => ({ main: null, colors: [], look: '', font: '' })),
  ])
  return { logo, ...styles }
}

module.exports = { readBrandLook, findLogos, findColors, findDesign, parseColor, FLYER_LOOKS, FLYER_FONTS }
