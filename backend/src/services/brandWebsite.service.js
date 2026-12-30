/**
 * BrandWebsite
 *
 * Reads a business's public website and returns plain text for the AI to turn
 * into a brand profile. Plain HTTP only, no browser, so it also runs on the
 * small hosted instance.
 *
 * The URL comes from a user and the request leaves from our server, so every
 * address is checked at connection time. Checking the hostname up front is not
 * enough: it can resolve differently a moment later, or redirect inwards.
 */
const dns = require('dns')
const net = require('net')
const http = require('http')
const https = require('https')
const axios = require('axios')
const logger = require('../utils/logger')

const MAX_PAGE_BYTES = 3 * 1024 * 1024
const MAX_PAGE_CHARS = 5000
const MAX_EXTRA_PAGES = 3
const MIN_USEFUL_CHARS = 200

/** An error whose message is safe and useful to show the user. */
class WebsiteError extends Error {}

// ─── Address safety ───────────────────────────────────────────────────────────

const blocked = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(address, prefix, 'ipv4')
// Transition ranges can wrap a private IPv4 address inside a public looking IPv6 one
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) {
  blocked.addSubnet(address, prefix, 'ipv6')
}
const publicV6 = new net.BlockList()
publicV6.addSubnet('2000::', 3, 'ipv6')

const isPublicIp = (ip) => {
  const family = net.isIP(ip)
  if (family === 4) return !blocked.check(ip, 'ipv4')
  if (family === 6) return publicV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6')
  return false
}

const refuse = () => new WebsiteError('That address is not a public website.')

const safeLookup = (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err)
    if (!addresses.length || addresses.some((a) => !isPublicIp(a.address))) return cb(refuse())
    if (options.all) return cb(null, addresses)
    cb(null, addresses[0].address, addresses[0].family)
  })
}

/** Node skips the lookup for literal IPs, so those are checked here instead. */
const assertAllowed = ({ protocol, hostname, port }) => {
  const host = hostname.replace(/^\[|\]$/g, '')
  if (!['http:', 'https:'].includes(protocol)) throw refuse()
  if (port && !['80', '443'].includes(String(port))) throw refuse()
  if (net.isIP(host) && !isPublicIp(host)) throw refuse()
}

const parseWebsiteUrl = (input) => {
  const raw = String(input || '').trim()
  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    throw new WebsiteError('Enter a valid website address, like yourbusiness.com')
  }
  if (!url.hostname.includes('.') && !net.isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    throw new WebsiteError('Enter a valid website address, like yourbusiness.com')
  }
  assertAllowed(url)
  url.username = ''
  url.password = ''
  url.hash = ''
  return url
}

// ─── Fetching ─────────────────────────────────────────────────────────────────

/** Every request goes through the address checks, whatever it fetches. */
const request = (url, options) => axios.get(url.href, {
  timeout: 12000,
  signal: AbortSignal.timeout(15000),
  maxRedirects: 5,
  proxy: false,
  httpAgent: new http.Agent({ lookup: safeLookup }),
  httpsAgent: new https.Agent({ lookup: safeLookup }),
  beforeRedirect: assertAllowed,
  ...options,
  headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BrandProfileReader/1.0)', ...options.headers },
})

const fetchPage = async (url) => {
  const res = await request(url, {
    responseType: 'text',
    maxContentLength: MAX_PAGE_BYTES,
    headers: { Accept: 'text/html,application/xhtml+xml' },
  })
  if (!/html/i.test(res.headers['content-type'] || '')) {
    throw new WebsiteError('That link is not a web page. Use the address of your home page.')
  }
  return { html: res.data, url: new URL(res.request?.res?.responseUrl || url.href) }
}

/** A logo or stylesheet the page links to. It can live on another host, so it is checked again. */
const fetchFile = async (url, { maxBytes, accept }) => {
  assertAllowed(url)
  const res = await request(url, { responseType: 'arraybuffer', maxContentLength: maxBytes, headers: { Accept: accept } })
  return { data: Buffer.from(res.data), type: String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase() }
}

/** Turn a network failure into something the user can act on. */
const explain = (err) => {
  if (err instanceof WebsiteError) return err
  if (err.cause instanceof WebsiteError) return err.cause
  const status = err.response?.status
  if (status === 404) return new WebsiteError('That page was not found. Check the address and try again.')
  if ([401, 403, 429, 503].includes(status)) {
    return new WebsiteError('That website blocks automatic readers. Fill in your brand details by hand instead.')
  }
  if (err.code === 'ENOTFOUND') return new WebsiteError('We could not find that website. Check the address for typos.')
  return new WebsiteError('We could not open that website. Check it is online, then try again.')
}

// ─── Reading the page ─────────────────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: ',', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: '...', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·', pound: '£', euro: '€' }

const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? match
  const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ''
})

const attributes = (tag) => Object.fromEntries(
  [...tag.matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)]
    .map((m) => [m[1].toLowerCase(), decode(m[2] ?? m[3] ?? m[4] ?? '')])
)

/** Business facts that sites publish for search engines. Often the best source. */
const readStructuredData = (html) => {
  const keep = ['@type', 'name', 'description', 'slogan', 'areaServed', 'priceRange', 'foundingDate', 'knowsAbout']
  const facts = []
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data
    try { data = JSON.parse(body.trim()) } catch { continue }
    for (const node of [data].flat().flatMap((d) => d?.['@graph'] || d)) {
      const entry = Object.fromEntries(keep.filter((k) => node?.[k]).map((k) => [k, node[k]]))
      if (entry.name || entry.description) facts.push(JSON.stringify(entry).slice(0, 600))
    }
  }
  return facts.slice(0, 4)
}

const extractPage = (html) => {
  const meta = {}
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(tag)
    const key = (a.name || a.property || '').toLowerCase()
    if (key && a.content && !meta[key]) meta[key] = a.content.trim()
  }

  const text = decode(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template|iframe|nav|head|select)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/section|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
  // Sliders and mobile menus repeat the same lines, which would eat the budget
  const lines = [...new Set(text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 2))]

  return {
    title: decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim(),
    siteName: meta['og:site_name'] || '',
    description: meta.description || meta['og:description'] || '',
    structured: readStructuredData(html),
    text: lines.join('\n').slice(0, MAX_PAGE_CHARS),
  }
}

/** The pages most likely to describe the business, in order of usefulness. */
const PAGE_HINTS = [/about|story|who-we-are/i, /service|product|shop|menu|solution|feature|what-we-do/i, /pricing|faq|contact/i]

const findKeyPages = (html, base) => {
  const host = (h) => h.replace(/^www\./, '')
  const links = [...html.matchAll(/<a\b[^>]*>/gi)].flatMap(([tag]) => {
    try {
      const url = new URL(attributes(tag).href, base)
      url.hash = ''
      const usable = host(url.hostname) === host(base.hostname) && url.pathname !== base.pathname
        && !/\.(pdf|jpe?g|png|zip|docx?)$/i.test(url.pathname)
      return usable ? [url] : []
    } catch { return [] }
  })

  const picked = []
  for (const hint of PAGE_HINTS) {
    // The shortest match is the section page itself, not an item inside it
    const match = links
      .filter((u) => hint.test(u.pathname) && !picked.some((p) => p.pathname === u.pathname))
      .sort((a, b) => a.pathname.split('/').length - b.pathname.split('/').length || a.pathname.length - b.pathname.length)[0]
    if (match) picked.push(match)
  }
  return picked.slice(0, MAX_EXTRA_PAGES)
}

const formatPage = (url, page) => [
  `PAGE: ${url.pathname}`,
  page.title && `Title: ${page.title}`,
  page.siteName && `Site name: ${page.siteName}`,
  page.description && `Description: ${page.description}`,
  page.structured.length && `Business data: ${page.structured.join(' ')}`,
  page.text,
].filter(Boolean).join('\n')

// ─── Main ─────────────────────────────────────────────────────────────────────

/** @returns {Promise<{ url: string, pages: string[], home: { html: string, url: URL }, siteText: string }>} */
const readWebsite = async (input) => {
  const start = parseWebsiteUrl(input)

  let home
  try {
    home = await fetchPage(start)
  } catch (err) {
    logger.warn('brandWebsite: could not read site', { host: start.hostname, code: err.code, status: err.response?.status, err: err.message })
    throw explain(err)
  }

  const pages = [{ url: home.url, page: extractPage(home.html) }]
  const extras = await Promise.allSettled(findKeyPages(home.html, home.url).map(fetchPage))
  for (const result of extras) {
    if (result.status === 'fulfilled') pages.push({ url: result.value.url, page: extractPage(result.value.html) })
    else logger.info('brandWebsite: skipped a page', { code: result.reason.code, err: result.reason.message })
  }

  const useful = pages.reduce((n, { page }) => n + page.text.length + page.description.length + page.structured.join('').length, 0)
  if (useful < MIN_USEFUL_CHARS) {
    throw new WebsiteError('We could not find enough text on that website. Fill in your brand details by hand instead.')
  }

  return {
    url: home.url.href,
    pages: pages.map(({ url }) => url.pathname),
    home,
    siteText: pages.map(({ url, page }) => formatPage(url, page)).join('\n\n'),
  }
}

module.exports = { readWebsite, fetchFile, attributes, parseWebsiteUrl, extractPage, findKeyPages, isPublicIp, WebsiteError }
