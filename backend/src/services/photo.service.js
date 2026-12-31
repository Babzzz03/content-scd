/**
 * Stock photo search (Pixabay), and cutting the background out of a photo.
 *
 * Pixabay's rules shape this file: search results must be cached for 24 hours,
 * and its image links may be shown in results but not used in published work.
 * So a chosen photo is downloaded here and becomes the user's own upload.
 */
const axios = require('axios')
const { cloudinary } = require('../middleware/upload.middleware')
const logger = require('../utils/logger')

const API_URL = 'https://pixabay.com/api/'
const PER_PAGE = 24
// Pixabay's own order often puts loosely related pictures first, so a bigger
// batch is fetched and sorted here, then handed out a page at a time
const BATCH_PAGES = 3
const BATCH = PER_PAGE * BATCH_PAGES
const CACHE_MS = 24 * 60 * 60 * 1000
const CACHE_SIZE = 3000
const MAX_BYTES = 10 * 1024 * 1024

/** A problem the user can be told about. */
class PhotoError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

// ─── Cache ───────────────────────────────────────────────────────────────────

const cache = new Map()

const remember = (key, value) => {
  if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value)
  cache.set(key, { value, expires: Date.now() + CACHE_MS })
  return value
}

const recall = (key) => {
  const hit = cache.get(key)
  return hit && hit.expires > Date.now() ? hit.value : null
}

// ─── Pixabay ─────────────────────────────────────────────────────────────────

const request = async (params) => {
  const key = process.env.PIXABAY_API_KEY
  if (!key) throw new PhotoError('Photo search is not set up yet. You can still upload your own photo.', 503)
  try {
    const { data } = await axios.get(API_URL, { params: { key, ...params }, timeout: 15_000 })
    return data
  } catch (err) {
    // Log the status only: the full error holds the request URL, and the key is in it
    const status = err.response?.status
    logger.warn('Photo search failed', { status, code: err.code })
    if (status === 429) throw new PhotoError('Photo search is busy. Please try again in a minute.', 429)
    throw new PhotoError('Photo search is not available right now. You can still upload your own photo.', 502)
  }
}

const toPhoto = (hit) => ({
  id: hit.id,
  previewUrl: hit.webformatURL,
  alt: hit.tags || 'Photo',
  isGoodMatch: hit.isGoodMatch,
  photographer: hit.user,
  pageUrl: hit.pageURL,
})

/** "smiling", "smiles" and "smile" are the same thing in a list of tags. */
const stem = (word) => word.replace(/(ing|es|ed|s|e)$/, '') || word
const toStems = (text) => String(text).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).map(stem)

const PEOPLE = new Set(toStems('man men male woman women female person people boy girl child children kid baby family couple friends team bride groom businessman businesswoman freelancer'))
// Popular in the library, and wrong on a business flyer unless asked for
const ODD = new Set(toStems('surreal fantasy composing composite photomontage manipulation miniature figurine doll toy christmas santa halloween wedding shirtless bikini lingerie'))

/** The first tags say what a picture is of, the later ones what else is in it: a glass behind the parsley */
const MAIN_TAGS = 6
/** How far below the best match a picture still shows the same thing */
const FIT_RANGE = 1

/**
 * Pictures tagged with more of the words come first, and equal ones keep
 * Pixabay's order. When a person was asked for, a picture without one goes last:
 * "African man phone" otherwise answers with elephants.
 */
const rankHits = (hits, query) => {
  const wanted = [...new Set(toStems(query))]
  const actions = new Set(toStems((query.match(/\b\w+ing\b/gi) || []).join(' ')))
  const wantsPerson = wanted.some((word) => PEOPLE.has(word))
  const score = (hit) => {
    const main = toStems(String(hit.tags).split(',').slice(0, MAIN_TAGS).join(' '))
    const tags = [...new Set(toStems(hit.tags))]
    // "opening" says less about a picture than "curtains". A person already counts below
    const matches = wanted.filter((word) => tags.includes(word) && !PEOPLE.has(word))
      .reduce((sum, word) => sum + (main.includes(word) ? 1 : 0.5) * (actions.has(word) ? 0.5 : 1), 0)
    const hasPerson = wantsPerson && tags.some((tag) => PEOPLE.has(tag))
    // Asked for a man, a man comes before a boy
    const isThatPerson = main.some((tag) => PEOPLE.has(tag) && wanted.includes(tag))
    const isOdd = tags.some((tag) => ODD.has(tag) && !wanted.includes(tag))
    return matches + (hasPerson ? 3 : 0) + (isThatPerson ? 0.5 : 0) - (isOdd ? 1.5 : 0)
  }
  const ranked = hits.map((hit, i) => ({ hit, i, score: score(hit) })).sort((x, y) => y.score - x.score || x.i - y.i)
  return ranked.map((r) => ({ ...r.hit, isGoodMatch: r.score >= ranked[0].score - FIT_RANGE }))
}

const searchPhotos = async (query, page = 1) => {
  const q = String(query || '').trim().toLowerCase().slice(0, 100)
  if (!q) throw new PhotoError('Type what the photo should show, for example "birthday cake"')

  const batchNo = Math.ceil(page / BATCH_PAGES)
  const batch = await searchBatch(q, batchNo)
  const start = ((page - 1) % BATCH_PAGES) * PER_PAGE
  return {
    photos: batch.hits.slice(start, start + PER_PAGE).map(toPhoto),
    hasMore: start + PER_PAGE < batch.hits.length || batchNo * BATCH < Math.min(batch.total, 500),
  }
}

const searchBatch = async (q, batchNo) => {
  const cacheKey = `search:${q}:${batchNo}`
  const cached = recall(cacheKey)
  if (cached) return cached

  const data = await request({ q, page: batchNo, per_page: BATCH, image_type: 'photo', safesearch: true, min_width: 800 })
  const hits = rankHits(data.hits || [], q)
  // Pixabay wants every word to match. When nothing does, the main words still might
  if (!hits.length && batchNo === 1 && q.includes(' ')) return remember(cacheKey, await searchBatch(q.slice(0, q.lastIndexOf(' ')).trim(), 1))
  hits.forEach((hit) => remember(`photo:${hit.id}`, hit))
  return remember(cacheKey, { hits, total: data.totalHits || 0 })
}

/** Download one photo by id. Only an id is accepted, so nobody can make us fetch any other address. */
const getPhoto = async (id) => {
  if (!/^\d{1,12}$/.test(String(id))) throw new PhotoError('Photo not found', 404)

  const hit = recall(`photo:${id}`) || (await request({ id })).hits?.[0]
  if (!hit) throw new PhotoError('Photo not found', 404)

  const url = new URL(hit.largeImageURL || hit.webformatURL)
  if (url.protocol !== 'https:' || !/(^|\.)pixabay\.com$/.test(url.hostname)) throw new PhotoError('Photo not found', 404)

  let res
  try {
    res = await axios.get(url.href, { responseType: 'arraybuffer', timeout: 30_000, maxContentLength: MAX_BYTES })
  } catch (err) {
    logger.warn('Photo download failed', { id, status: err.response?.status, code: err.code })
    throw new PhotoError('That photo could not be loaded. Please try again or pick another.', 502)
  }
  const type = String(res.headers['content-type'] || '').split(';')[0]
  if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new PhotoError('That photo could not be loaded. Please pick another.', 502)

  return { name: `photo-${id}.${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`, dataUrl: `data:${type};base64,${Buffer.from(res.data).toString('base64')}` }
}

// ─── Background removal (Cloudinary) ─────────────────────────────────────────

const PHOTO_DATA_URL = /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i
const CUTOUT_WAIT_MS = 60 * 1000
const CUTOUT_POLL_MS = 1500

/**
 * Cut the subject out of a photo. Cloudinary works on a stored picture, so ours
 * is stored for the few seconds this takes and then deleted.
 * It answers 423 for as long as the picture is still being worked on.
 */
const removeBackground = async (dataUrl, { waitMs = CUTOUT_WAIT_MS, pollMs = CUTOUT_POLL_MS } = {}) => {
  if (typeof dataUrl !== 'string' || dataUrl.length > MAX_BYTES * 0.8 || !PHOTO_DATA_URL.test(dataUrl)) {
    throw new PhotoError('Use a PNG, JPG or WebP photo under 5 MB')
  }

  let file
  try {
    file = await cloudinary.uploader.upload(dataUrl, { folder: 'postflow/cutouts', transformation: [{ width: 1400, height: 1400, crop: 'limit' }] })
  } catch (err) {
    logger.warn('Cutout upload failed', { status: err.http_code, err: err.message })
    throw new PhotoError('That photo could not be processed. Please try again or use another.', 502)
  }

  try {
    // Trimmed, so the subject fills the space a flyer gives it
    const url = cloudinary.url(file.public_id, {
      secure: true, sign_url: true, version: file.version, format: 'webp',
      transformation: [{ effect: 'background_removal' }, { effect: 'trim' }, { quality: 90 }],
    })
    const until = Date.now() + waitMs
    for (;;) {
      const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30_000, maxContentLength: MAX_BYTES, validateStatus: () => true })
      if (res.status === 200) return { dataUrl: `data:image/webp;base64,${Buffer.from(res.data).toString('base64')}` }
      if (res.status !== 423 || Date.now() > until) {
        logger.warn('Background removal failed', { status: res.status, reason: res.headers['x-cld-error'] })
        throw new PhotoError(res.status === 423
          ? 'Removing the background is taking too long. Please try again in a minute.'
          : 'The background could not be removed from this photo. You can still use it as it is.', 502)
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs))
    }
  } catch (err) {
    if (err instanceof PhotoError) throw err
    logger.warn('Background removal failed', { code: err.code, err: err.message })
    throw new PhotoError('The background could not be removed right now. Please try again.', 502)
  } finally {
    cloudinary.uploader.destroy(file.public_id, { invalidate: true })
      .catch((err) => logger.warn('Cutout source not deleted', { publicId: file.public_id, err: err.message }))
  }
}

module.exports = { searchPhotos, getPhoto, removeBackground, PhotoError }
