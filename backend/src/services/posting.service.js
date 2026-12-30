/**
 * PostingService
 *
 * Orchestrates publishing a Post document through the automation layer.
 * Called by the scheduler job and the "publish now" API endpoint.
 *
 * Media handling:
 *   Posts may have Cloudinary URLs in mediaUrls[]. The automation layer
 *   needs local file paths. We download to a temp dir before posting,
 *   then delete the temp files afterwards.
 */
const fs   = require('fs')
const os   = require('os')
const path = require('path')
const { Readable } = require('stream')
const { pipeline } = require('stream/promises')

const Post            = require('../models/Post')
const PlatformAccount = require('../models/PlatformAccount')
const { decryptObject } = require('./encryption.service')
const AutomationHub   = require('../../automation')
const logger          = require('../utils/logger')
const { AUTOMATION }  = require('../config/constants')

// ─── Helpers ─────────────────────────────────────────────────────────────────

const DOWNLOAD_TRIES = 3

/** Download a URL to a temp file. Returns the local path. */
const downloadToTemp = async (url, { retryDelay = 2000 } = {}) => {
  const ext  = (url.split('?')[0].match(/\.(\w+)$/) || [, 'jpg'])[1]
  const dest = path.join(os.tmpdir(), `pf_media_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`)

  // Nothing has been posted yet at this point, so trying again is always safe
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
      if (!res.ok) throw new Error(`status ${res.status}`)
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest))
      return dest
    } catch (err) {
      await fs.promises.rm(dest, { force: true })
      const reason = err.cause?.code || err.message
      if (attempt >= DOWNLOAD_TRIES) throw new Error(`Could not download the post's media: ${reason}`)
      logger.warn('Media download failed, trying again', { attempt, reason })
      await new Promise((resolve) => setTimeout(resolve, retryDelay * attempt))
    }
  }
}

/** Download all URLs (skips already-local paths). Returns temp paths + cleanup fn. */
const resolveMediaUrls = async (urls = [], options) => {
  const isRemote = (u) => /^https?:\/\//.test(u)
  // Wait for every download, even after one fails, so no temp file is left behind
  const results = await Promise.allSettled(urls.map((u) => (isRemote(u) ? downloadToTemp(u, options) : u)))

  const cleanup = () => {
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && isRemote(urls[i])) fs.rmSync(r.value, { force: true })
    })
  }

  const failed = results.find((r) => r.status === 'rejected')
  if (failed) {
    cleanup()
    throw failed.reason
  }
  return { localPaths: results.map((r) => r.value), cleanup }
}

// ─── Main publish ─────────────────────────────────────────────────────────────

const publishPost = async (postId) => {
  const post = await Post.findById(postId)
  if (!post) throw new Error(`Post ${postId} not found`)
  if (!['scheduled', 'draft'].includes(post.status)) {
    logger.warn('publishPost called on non-publishable post', { postId, status: post.status })
    return
  }

  post.status = 'publishing'
  post.automationAttempts += 1
  await post.save()

  const account = await PlatformAccount.findOne({
    _id: post.platformAccountId,
    user: post.user,
    platform: post.platform,
    isActive: true,
  }).select('+encryptedCredentials')

  if (!account) return markFailed(post, 'No active platform account found for this post')

  let cookie
  try {
    cookie = decryptObject(account.encryptedCredentials)
  } catch (err) {
    return markFailed(post, `Failed to decrypt cookie: ${err.message}`)
  }

  const sessionsDir = path.resolve(process.env.SESSIONS_DIR || './automation/sessions')

  // Download Cloudinary media to temp files so Playwright can setInputFiles()
  let media
  try {
    media = await resolveMediaUrls(post.mediaUrls || [])
  } catch (err) {
    // Left as "publishing", the post would be stuck: every retry skips that status
    post.status = 'scheduled'
    await post.save()
    throw err
  }
  const { localPaths: mediaUrls, cleanup } = media

  const payload = {
    platform:    post.platform,
    cookie,
    username:    account.username,
    sessionFile: account.sessionFile
      ? path.resolve(sessionsDir, account.sessionFile)
      : null,
    content:     post.content,
    hashtags:    post.hashtags || [],
    mediaUrls,
    postType:    post.postType,
    threadParts: post.threadParts || [],
    dailyPostCount: account.dailyPostCount || 0,
  }

  try {
    const result = await AutomationHub.publish(payload)

    post.status      = 'published'
    post.publishedAt = new Date()
    post.platformPostId = result.postId || null

    if (result.sessionFile) {
      account.sessionFile = path.relative(sessionsDir, result.sessionFile)
    }
    account.lastUsedAt    = new Date()
    account.dailyPostCount = (account.dailyPostCount || 0) + 1
    account.lastError     = null
    await account.save()
    await post.save()

    logger.info('Post published', { postId, platform: post.platform })
  } catch (err) {
    logger.error('Automation failed', { postId, err: err.message })
    account.lastError = err.message
    await account.save()

    if (post.automationAttempts >= AUTOMATION.maxRetries) {
      return markFailed(post, err.message)
    }
    post.status = 'scheduled'
    await post.save()
    throw err
  } finally {
    cleanup()
  }
}

const markFailed = async (post, reason) => {
  post.status = 'failed'
  post.automationError = reason
  await post.save()
  logger.error('Post permanently failed', { postId: post._id, reason })
}

module.exports = { publishPost, resolveMediaUrls }
