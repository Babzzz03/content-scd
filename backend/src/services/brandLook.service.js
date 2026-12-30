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

const readColors = async (html, base) => {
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
  return findColors(css, theme?.content)
}

/** @returns {Promise<{ logo: string|null, main: string|null, colors: string[] }>} logo as a data URL */
const readBrandLook = async ({ html, url }) => {
  const [logo, { main, colors }] = await Promise.all([
    readLogo(html, url),
    readColors(html, url).catch(() => ({ main: null, colors: [] })),
  ])
  return { logo, main, colors }
}

module.exports = { readBrandLook, findLogos, findColors, parseColor }
