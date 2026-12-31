/**
 * The pictures and videos of posts, and when they may be deleted.
 *
 * Every platform keeps a copy of its own, so ours only takes up space once a post
 * is out. It is not deleted at once: Instagram and LinkedIn may still be fetching
 * it, and the customer needs time to see a problem. Drafts, scheduled posts and
 * posts that failed keep their files, because sending them again needs those.
 */
const { cloudinary } = require('../middleware/upload.middleware')
const Post = require('../models/Post')
const logger = require('../utils/logger')

const DAY = 24 * 60 * 60_000
const KEEP_DAYS = 7
/** A picture that cannot be made small by then never will be. It must not block the rest */
const PREVIEW_TRY_DAYS = 14
const BATCH = 200
const PREVIEW_FOLDER = 'postflow/previews'

/** Which file an address stands for, or null when it is not one of our uploads. */
const fileOf = (url) => {
  const match = String(url).match(/^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/.*?(postflow\/(?:uploads|previews)\/[^/?#]+?)(?:\.\w+)?$/)
  if (!match || match[1] !== cloudinary.config().cloud_name) return null
  try {
    return { type: match[2], publicId: decodeURIComponent(match[3]) }
  } catch {
    return null
  }
}

/** Already gone is fine. Anything else is thrown, so it can be tried again. */
const deleteFile = async (url) => {
  const file = fileOf(url)
  if (!file) return
  const { result } = await cloudinary.uploader.destroy(file.publicId, { resource_type: file.type, invalidate: true })
  if (!['ok', 'not found'].includes(result)) throw new Error(`Cloudinary answered ${result}`)
}

/** Deletes the files of one post, except those another post still uses. */
const deleteFilesOf = async (post) => {
  for (const url of [...(post.mediaUrls ?? []), ...(post.previewUrls ?? [])]) {
    if (!(await Post.exists({ _id: { $ne: post._id }, $or: [{ mediaUrls: url }, { previewUrls: url }] }))) await deleteFile(url)
  }
}

/** A few kilobytes, so the customer still sees what the post looked like. Videos often start black. */
const makePreview = async (url) => {
  const file = fileOf(url)
  if (!file) return null
  const small = cloudinary.url(file.publicId, {
    secure: true, resource_type: file.type, format: 'jpg',
    transformation: [{ width: 320, height: 320, crop: 'limit', quality: 'auto:low', ...(file.type === 'video' && { start_offset: '10p' }) }],
  })
  const saved = await cloudinary.uploader.upload(small, {
    folder: PREVIEW_FOLDER, public_id: file.publicId.split('/').pop(), overwrite: true,
  })
  return saved.secure_url
}

const clearPost = async (post, now) => {
  // Saved before anything is deleted. A crash after that only means doing it again
  if (!post.previewUrls?.length) {
    const previewUrls = []
    for (const url of post.mediaUrls) {
      try {
        previewUrls.push(await makePreview(url))
      } catch (err) {
        if (now - post.publishedAt < PREVIEW_TRY_DAYS * DAY) throw err
      }
    }
    post.previewUrls = previewUrls.filter(Boolean)
    await Post.updateOne({ _id: post._id, status: 'published' }, { $set: { previewUrls: post.previewUrls } })
  }
  await deleteFilesOf({ _id: post._id, mediaUrls: post.mediaUrls })
  await Post.updateOne({ _id: post._id, status: 'published' }, { $set: { mediaUrls: [] } })
}

/** Every hour. One post that does not work must not hold up the others. */
const clearPostedMedia = async (now = Date.now()) => {
  const due = await Post.find({
    status: 'published',
    publishedAt: { $lt: new Date(now - KEEP_DAYS * DAY) },
    'mediaUrls.0': { $exists: true },
  }).sort({ publishedAt: 1 }).limit(BATCH).select('mediaUrls previewUrls publishedAt').lean()

  let cleared = 0
  for (const post of due) {
    try {
      await clearPost(post, now)
      cleared++
    } catch (err) {
      logger.warn('Files of a posted post not deleted yet', { postId: post._id, code: err.http_code ?? err.code, err: err.message })
    }
  }
  if (due.length) logger.info('Old files of posted posts deleted', { cleared, left: due.length - cleared })
  return cleared
}

module.exports = { clearPostedMedia, deleteFilesOf, fileOf }
