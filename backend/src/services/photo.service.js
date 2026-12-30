/**
 * Stock photo search (Pixabay).
 *
 * Pixabay's rules shape this file: search results must be cached for 24 hours,
 * and its image links may be shown in results but not used in published work.
 * So a chosen photo is downloaded here and becomes the user's own upload.
 */
const axios = require('axios')
const logger = require('../utils/logger')

const API_URL = 'https://pixabay.com/api/'
const PER_PAGE = 24
const CACHE_MS = 24 * 60 * 60 * 1000
const CACHE_SIZE = 500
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
  photographer: hit.user,
  pageUrl: hit.pageURL,
})

const searchPhotos = async (query, page = 1) => {
  const q = String(query || '').trim().toLowerCase().slice(0, 100)
  if (!q) throw new PhotoError('Type what the photo should show, for example "birthday cake"')

  const cacheKey = `search:${q}:${page}`
  const cached = recall(cacheKey)
  if (cached) return cached

  const data = await request({ q, page, per_page: PER_PAGE, image_type: 'photo', safesearch: true, min_width: 800 })
  const hits = data.hits || []
  hits.forEach((hit) => remember(`photo:${hit.id}`, hit))
  return remember(cacheKey, {
    photos: hits.map(toPhoto),
    hasMore: page * PER_PAGE < Math.min(data.totalHits || 0, 500),
  })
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

module.exports = { searchPhotos, getPhoto, PhotoError }
