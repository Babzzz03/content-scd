/**
 * Reads one public X post from its link: the words, the photos and the videos.
 *
 * It uses the public endpoints behind X's own embedded posts, so no cookie, no
 * login and no browser are involved and the user's account is never at risk.
 * One gives everything but refuses some servers. The other is official and always
 * answers, with the words only. For the rest the user can let the browser extension
 * open the post once, in their own browser, see importSeen.
 *
 * Only the post id is taken from the link. The address we fetch is always our
 * own, so a pasted link can never make the server open anything else.
 */
const { Transform } = require('stream')
const { pipeline } = require('stream/promises')
const https = require('https')
const axios = require('axios')
const logger = require('../utils/logger')

const POST_URL = 'https://cdn.syndication.twimg.com/tweet-result'
const OEMBED_URL = 'https://publish.x.com/oembed'
const PHOTO_HOST = 'pbs.twimg.com'
const VIDEO_HOST = 'video.twimg.com'
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
// The same limit as an upload, since that is where the video goes next
const maxVideoBytes = () => parseInt(process.env.MAX_FILE_SIZE_MB || '50', 10) * 1024 * 1024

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

const SHORT_LINK = /https:\/\/t\.co\/\w+/g
const MAX_LINKS = 30

/**
 * X replaces every link with a short one of its own. We ask only X where it goes
 * and never open that address. A link we cannot look up stays short, and works.
 */
const writeOutLinks = async (text) => {
  const links = [...new Set(text.match(SHORT_LINK))].slice(0, MAX_LINKS)
  const found = new Map(await Promise.all(links.map(async (link) => {
    try {
      const res = await axios.get(link, { maxRedirects: 0, timeout: 10_000, validateStatus: (status) => status === 301 || status === 302 })
      const full = String(res.headers.location || '')
      return [link, /^https?:\/\/\S+$/.test(full) ? full : link]
    } catch (err) {
      logger.warn('X import: link not looked up', { status: err.response?.status, code: err.code })
      return [link, link]
    }
  })))
  return text.replace(SHORT_LINK, (link) => found.get(link) ?? link)
}

/** The same, from the HTML of the embed service. Its links are still the short ones. */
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

const FILE_TIMEOUT = 30_000
/** Node's own connections are dropped after 5 seconds, also while still opening. Slow internet needs longer */
const patient = new https.Agent({ keepAlive: true, timeout: FILE_TIMEOUT })
const DROPPED = /^(ECONNABORTED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH)$/

/** Asks again when the connection fails. An answer, even a refusal, is final. */
const getFile = async (url, options, triesLeft = 2) => {
  try {
    return await axios.get(url, { timeout: FILE_TIMEOUT, httpsAgent: patient, maxRedirects: 0, ...options })
  } catch (err) {
    if (err.response || !DROPPED.test(err.code) || !triesLeft) throw err
    return getFile(url, options, triesLeft - 1)
  }
}

const downloadPhoto = async (address, name) => {
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.hostname !== PHOTO_HOST) throw new Error('unexpected photo host')
  // On X's own pages the kind of file is not in the name but beside it
  const format = url.searchParams.get('format')
  url.search = /^(jpg|png|webp)$/.test(format) ? `?format=${format}&name=large` : '?name=large'
  const res = await getFile(url.href, { responseType: 'arraybuffer', maxContentLength: MAX_PHOTO_BYTES })
  const type = String(res.headers['content-type'] || '').split(';')[0]
  if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new Error(`unexpected type ${type}`)
  return {
    kind: 'photo',
    name: `${name}.${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`,
    dataUrl: `data:${type};base64,${Buffer.from(res.data).toString('base64')}`,
  }
}

// ─── The videos ───────────────────────────────────────────────────────────────

/** X keeps several sizes of a video. Take the best one that still fits in an upload. */
const pickVideo = ({ video_info: info }, name) => {
  const seconds = (info?.duration_millis || 0) / 1000
  const files = (info?.variants || [])
    .filter((v) => v.content_type === 'video/mp4' && v.url)
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
  // The bitrate is an average, so leave some room
  const fits = files.find((v) => ((v.bitrate || 0) * seconds) / 8 < maxVideoBytes() * 0.9)
  if (!fits) throw new Error(files.length ? 'too big' : 'no mp4')
  return { kind: 'video', name: `${name}.mp4`, url: fits.url, seconds: Math.round(seconds) }
}

/** Pass a video on to the browser, which cannot fetch it from X itself. */
const sendVideo = async (address, res) => {
  let url
  try { url = new URL(address) } catch { throw new ImportError('Video not found', 404) }
  if (url.protocol !== 'https:' || url.host !== VIDEO_HOST || url.username || !url.pathname.endsWith('.mp4')) throw new ImportError('Video not found', 404)

  let source
  try {
    source = await getFile(url.href, { responseType: 'stream' })
  } catch (err) {
    logger.warn('X import: video failed', { status: err.response?.status, code: err.code })
    throw new ImportError('The video could not be loaded from X.', 502)
  }
  const size = Number(source.headers['content-length']) || 0
  const isMp4 = /^video\/mp4/.test(source.headers['content-type'] || '')
  if (!isMp4 || size > maxVideoBytes()) {
    source.data.destroy()
    logger.warn('X import: video refused', { type: source.headers['content-type'], size })
    throw new ImportError(isMp4 ? 'That video is too big to import.' : 'The video could not be loaded from X.', 502)
  }

  res.set('Content-Type', 'video/mp4')
  if (size) res.set('Content-Length', String(size))
  let sent = 0
  const limit = new Transform({
    transform(chunk, _enc, done) {
      sent += chunk.length
      done(sent > maxVideoBytes() ? new Error('video over the limit') : null, chunk)
    },
  })
  // The answer has started by now, so a failure can only cut it short. The browser sees that
  await pipeline(source.data, limit, res).catch((err) => logger.warn('X import: video cut off', { sent, code: err.code, err: err.message }))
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
      text: await writeOutLinks(text),
      media: [],
      missingMedia: 0,
      hasHiddenMedia: hasMedia,
      isCut: text.endsWith('…'),
    }
  }

  return toResult(id, post)
}

const toResult = async (id, post) => {
  // A removed or restricted post comes back as a tombstone with a 200
  if (post?.__typename !== 'Tweet' || !post.user?.screen_name) {
    logger.warn('X import: no post in the answer', { id, type: post?.__typename })
    throw new ImportError(NOT_FOUND, 404)
  }

  const wanted = post.mediaDetails || []
  const results = await Promise.allSettled(wanted.map(async (m, i) => {
    const name = `x-${id}-${i + 1}`
    // An X "GIF" is really a short video without sound
    return m.type === 'photo' ? downloadPhoto(m.media_url_https, name) : pickVideo(m, name)
  }))
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      logger.warn('X import: media failed', { id, item: i + 1, type: wanted[i].type, status: r.reason.response?.status, code: r.reason.code, err: r.reason.message })
    }
  })
  const media = results.filter((r) => r.status === 'fulfilled').map((r) => r.value)

  return {
    url: `https://x.com/${post.user.screen_name}/status/${id}`,
    author: { name: post.user.name || post.user.screen_name, handle: post.user.screen_name },
    text: readText(post),
    media,
    // Said out loud, so nobody publishes half a post without knowing
    missingMedia: wanted.length - media.length,
    hasHiddenMedia: false,
    isCut: Boolean(post.note_tweet),
  }
}

// ─── Seen in the user's own browser ───────────────────────────────────────────

const MAX_SEEN_TEXT = 25_000

/** The addresses are checked once more when a video is fetched, see sendVideo */
const seenVideos = (videos) => (Array.isArray(videos) ? videos : []).slice(0, 4).map((video) => ({
  type: 'video',
  video_info: {
    duration_millis: Number(video?.duration) || 0,
    variants: (Array.isArray(video?.files) ? video.files : [])
      .filter((file) => typeof file?.url === 'string' && file.url.startsWith(`https://${VIDEO_HOST}/`))
      .slice(0, 12)
      .map(({ url, bitrate }) => ({ content_type: 'video/mp4', url, bitrate: Number(bitrate) || 0 })),
  },
}))

/**
 * X shows photos only to people who are signed in. The browser extension opens
 * the post once and tells us what is on the page. We still fetch the files
 * ourselves, and only from X, so what comes in here cannot send us elsewhere.
 */
const importSeen = async (link, seen) => {
  const id = parsePostId(link)
  const handle = String(seen?.author?.handle || '')
  if (!/^\w{1,15}$/.test(handle)) throw new ImportError('The post could not be read. Please try again.')
  const list = (value, max) => (Array.isArray(value) ? value : []).filter((v) => typeof v === 'string').slice(0, max)
  const post = {
    __typename: 'Tweet',
    text: '',
    user: { screen_name: handle, name: String(seen.author.name || handle).slice(0, 100) },
    mediaDetails: [
      ...list(seen.photos, 4).map((url) => ({ type: 'photo', media_url_https: url })),
      ...seenVideos(seen.videos),
      ...list(seen.gifs, 4).map((url) => ({ type: 'animated_gif', video_info: { variants: [{ content_type: 'video/mp4', url }] } })),
    ],
  }
  const result = await toResult(id, post)
  // What the page shows is what people read. Nothing in it is escaped any more
  return { ...result, text: await writeOutLinks(String(seen.text || '').slice(0, MAX_SEEN_TEXT).trim()), hasVideo: seen.hasVideo === true }
}

module.exports = { importPost, importSeen, sendVideo, pickVideo, parsePostId, readText, ImportError }
