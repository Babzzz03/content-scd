/**
 * Reads one public X post from its link: the words and the photos.
 *
 * It uses the public endpoints behind X's own embedded posts, so no cookie, no
 * login and no browser are involved and the user's account is never at risk.
 * One gives words and photos but refuses some servers. The other is official and
 * always answers, with the words only.
 *
 * Only the post id is taken from the link. The address we fetch is always our
 * own, so a pasted link can never make the server open anything else.
 */
const axios = require('axios')
const logger = require('../utils/logger')

const POST_URL = 'https://cdn.syndication.twimg.com/tweet-result'
const OEMBED_URL = 'https://publish.x.com/oembed'
const PHOTO_HOST = 'pbs.twimg.com'
const MAX_PHOTO_BYTES = 10 * 1024 * 1024

/** A problem the user can be told about. */
class ImportError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

// ─── The link ─────────────────────────────────────────────────────────────────

const parsePostId = (input) => {
  const raw = String(input || '').trim()
  let url
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    throw new ImportError('Paste the link of an X post, like https://x.com/name/status/123')
  }
  if (!/^((www|mobile|m)\.)?(x|twitter)\.com$/i.test(url.hostname)) {
    throw new ImportError('That is not an X link. Paste one that starts with x.com or twitter.com')
  }
  const id = url.pathname.match(/\/status(?:es)?\/(\d{1,20})(?:\/|$)/)?.[1]
  if (!id) throw new ImportError('That link does not point to a single post. Open the post on X, then copy its link.')
  return id
}

// ─── The words ────────────────────────────────────────────────────────────────

/** X escapes these three and nothing else. "&amp;" goes last, or "&amp;lt;" would be decoded twice. */
const decode = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** The post as a person reads it: full links, and no t.co link standing in for a photo. */
const readText = (post) => {
  // A reply starts with the names it answers, which X hides. Positions count characters, not UTF-16 units
  let text = [...String(post.text || '')].slice(post.display_text_range?.[0] || 0).join('')
  for (const { url } of post.entities?.media || []) text = text.split(url).join('')
  for (const { url, expanded_url: full } of post.entities?.urls || []) {
    if (url && full) text = text.split(url).join(full)
  }
  return decode(text).replace(/[ \t]+$/gm, '').trim()
}

/** The same, from the HTML of the embed service. The links there already show what they are. */
const readEmbed = (html) => {
  const media = /<a\b[^>]*>pic\.(?:twitter|x)\.com\/\w+<\/a>/g
  const text = html
    .replace(media, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d{1,7});/g, (match, code) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match))
  return { text: decode(text).replace(/[ \t]+$/gm, '').trim(), hasMedia: html.search(media) >= 0 }
}

// ─── The photos ───────────────────────────────────────────────────────────────

const downloadPhoto = async (address, name) => {
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.hostname !== PHOTO_HOST) throw new Error('unexpected photo host')
  url.search = '?name=large'
  const res = await axios.get(url.href, {
    responseType: 'arraybuffer', timeout: 30_000, maxContentLength: MAX_PHOTO_BYTES, maxRedirects: 0,
  })
  const type = String(res.headers['content-type'] || '').split(';')[0]
  if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new Error(`unexpected type ${type}`)
  return {
    name: `${name}.${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`,
    dataUrl: `data:${type};base64,${Buffer.from(res.data).toString('base64')}`,
  }
}

// ─── The post ─────────────────────────────────────────────────────────────────

const NOT_FOUND = 'X did not share that post. It may be deleted, private or age restricted.'

/** The endpoint wants a token worked out from the id, the same way X's embed script does it. */
const tokenFor = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')

/** Null when X will not answer this server, which it does not do for every address. */
const fetchPost = async (id) => {
  try {
    const { data } = await axios.get(POST_URL, { params: { id, token: tokenFor(id), lang: 'en' }, timeout: 15_000 })
    return data
  } catch (err) {
    const status = err.response?.status
    logger.warn('X import: no full post', { id, status, code: err.code })
    if (status === 404) throw new ImportError(NOT_FOUND, 404)
    return null
  }
}

/**
 * X's official embed service. It answers where the other one refuses, but gives
 * only the words: a photo shows up as a pic.twitter.com link and nothing more.
 */
const fetchWords = async (id) => {
  let data
  try {
    ({ data } = await axios.get(OEMBED_URL, { params: { url: `https://x.com/i/status/${id}`, omit_script: 1, dnt: true }, timeout: 15_000 }))
  } catch (err) {
    const status = err.response?.status
    logger.warn('X import: embed failed', { id, status, code: err.code })
    if ([403, 404].includes(status)) throw new ImportError(NOT_FOUND, 404)
    if (status === 429) throw new ImportError('X is busy right now. Please try again in a few minutes.', 429)
    throw new ImportError('We could not reach X. Please try again in a moment.', 502)
  }
  const handle = String(data?.author_url || '').match(/^https:\/\/(?:x|twitter)\.com\/(\w+)$/)?.[1]
  const html = String(data?.html || '').match(/<p\b[^>]*>([\s\S]*?)<\/p>/)?.[1]
  if (!handle || html === undefined) {
    logger.warn('X import: no post in the embed', { id })
    throw new ImportError(NOT_FOUND, 404)
  }
  return { ...readEmbed(html), author: { name: data.author_name || handle, handle } }
}

const importPost = async (link) => {
  const id = parsePostId(link)
  const post = await fetchPost(id)
  if (!post) {
    const { author, text, hasMedia } = await fetchWords(id)
    return {
      url: `https://x.com/${author.handle}/status/${id}`,
      author,
      text,
      photos: [],
      missingPhotos: 0,
      hasVideo: false,
      hasHiddenMedia: hasMedia,
      isCut: text.endsWith('…'),
    }
  }

  // A removed or restricted post comes back as a tombstone with a 200
  if (post?.__typename !== 'Tweet' || !post.user?.screen_name) {
    logger.warn('X import: no post in the answer', { id, type: post?.__typename })
    throw new ImportError(NOT_FOUND, 404)
  }

  const media = post.mediaDetails || []
  const wanted = media.filter((m) => m.type === 'photo')
  const results = await Promise.allSettled(wanted.map((m, i) => downloadPhoto(m.media_url_https, `x-${id}-${i + 1}`)))
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      logger.warn('X import: photo failed', { id, photo: i + 1, status: r.reason.response?.status, code: r.reason.code, err: r.reason.message })
    }
  })
  const photos = results.filter((r) => r.status === 'fulfilled').map((r) => r.value)

  return {
    url: `https://x.com/${post.user.screen_name}/status/${id}`,
    author: { name: post.user.name || post.user.screen_name, handle: post.user.screen_name },
    text: readText(post),
    photos,
    // Said out loud, so nobody publishes half a post without knowing
    missingPhotos: wanted.length - photos.length,
    hasVideo: media.some((m) => m.type !== 'photo'),
    hasHiddenMedia: false,
    isCut: Boolean(post.note_tweet),
  }
}

module.exports = { importPost, parsePostId, readText, ImportError }
