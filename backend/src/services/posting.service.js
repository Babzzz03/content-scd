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
const { recordFailure } = require('./accountHealth.service')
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

// ─── What to tell the user ────────────────────────────────────────────────────

const PLATFORM_LABELS = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram' }

/** Raw browser errors mean nothing to a user. The log keeps the original. */
const explainFailure = (err, platform) => {
  const label = PLATFORM_LABELS[platform] || 'The platform'
  const message = err.message || ''
  if (/cookie is invalid or expired|decrypt/i.test(message)) return `Your ${label} connection has expired. Reconnect it in Settings, then try again.`
  if (/daily posting limit/i.test(message)) return `You have reached today's posting limit for ${label}. Try again tomorrow.`
  if (/captcha|checkpoint|challenge/i.test(message)) return `${label} wants you to confirm it is you. Open ${label}, clear the check, then try again.`
  if (/media/i.test(message)) return 'The picture or video could not be loaded. Try again in a moment.'
  return `${label} did not accept the post. Try again in a moment.`
}

const maybeLive = (platform) => {
  const label = PLATFORM_LABELS[platform]
  return `We pressed Post but could not confirm it. Check ${label} first, because it may already be live.`
}

// ─── Main publish ─────────────────────────────────────────────────────────────

const SAVE_TRIES = 5

/** The post is out and only the record is missing, so this must not give up early. */
const saveSurely = async (doc, { retryDelay = 2000 } = {}) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await doc.save()
    } catch (err) {
      if (attempt >= SAVE_TRIES) throw err
      logger.warn('Could not save a published post, trying again', { attempt, err: err.message })
      await new Promise((resolve) => setTimeout(resolve, retryDelay * attempt))
    }
  }
}

const publishPost = async (postId, options) => {
  // Claimed in one step. Reading first and saving after would let "Publish now"
  // and the scheduler both take the same post and send it twice.
  const post = await Post.findOneAndUpdate(
    { _id: postId, status: { $in: ['scheduled', 'draft'] }, publishKey: null },
    { $set: { status: 'publishing', submittedAt: null }, $inc: { automationAttempts: 1 } },
    { new: true }
  )
  if (!post) {
    logger.warn('publishPost: post is gone, already sent or being sent', { postId })
    return
  }

  const account = await PlatformAccount.findOne({
    _id: post.platformAccountId,
    user: post.user,
    platform: post.platform,
    isActive: true,
  }).select('+encryptedCredentials')

  if (!account) {
    return markFailed(post, `Your ${PLATFORM_LABELS[post.platform]} account is not connected. Connect it in Settings, then try again.`)
  }

  // A checkpoint stops everything, posts included, until the owner clears it
  if (account.health === 'checkpointed') return markFailed(post, explainFailure(new Error('checkpoint'), post.platform))
  // After X limits an account, posting carries on only once the pause is over
  if (post.platform === 'x' && account.health === 'rate_limited' && account.cooldownUntil > new Date()) {
    post.status = 'scheduled'
    post.scheduledAt = account.cooldownUntil
    post.automationAttempts -= 1
    await post.save()
    logger.info('publishPost: the account is cooling down, post moved', { postId, until: account.cooldownUntil })
    return
  }

  let cookie
  try {
    cookie = decryptObject(account.encryptedCredentials)
  } catch (err) {
    logger.error('Failed to decrypt cookie', { postId, err: err.message })
    return markFailed(post, explainFailure(new Error('decrypt'), post.platform))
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
    // Saved before the click, so even a crash one moment later leaves a trace.
    // If this save fails the click never happens, which is the safe way round.
    onSubmit: async () => {
      post.submittedAt = new Date()
      await post.save()
    },
  }

  let result
  try {
    result = await AutomationHub.publish(payload)
  } catch (err) {
    logger.error('Automation failed', { postId, submitted: Boolean(post.submittedAt), err: err.message })
    account.lastError = err.message
    const isCheckpoint = err.code === 'CHECKPOINT'
    await (isCheckpoint ? recordFailure(account, err) : account.save())
      .catch((e) => logger.warn('Could not save the account error', { postId, err: e.message }))

    // Sending again is only safe while nothing was submitted
    if (post.submittedAt) return markFailed(post, maybeLive(post.platform))
    if (isCheckpoint || post.automationAttempts >= AUTOMATION.maxRetries) {
      return markFailed(post, explainFailure(err, post.platform))
    }
    post.status = 'scheduled'
    await post.save()
    throw err
  } finally {
    cleanup()
  }

  post.status      = 'published'
  post.publishedAt = new Date()
  post.platformPostId = result.postId || null
  post.automationError = null
  await saveSurely(post, options)
  logger.info('Post published', { postId, platform: post.platform })

  if (result.sessionFile) {
    account.sessionFile = path.relative(sessionsDir, result.sessionFile)
  }
  account.lastUsedAt    = new Date()
  account.dailyPostCount = (account.dailyPostCount || 0) + 1
  account.lastError     = null
  // The post is out. A failure here must not reach the job, which would retry it.
  await account.save().catch((err) => logger.error('Could not update the account after posting', { postId, err: err.message }))
}

const markFailed = async (post, reason) => {
  post.status = 'failed'
  post.automationError = reason
  await post.save()
  logger.error('Post permanently failed', { postId: post._id, reason })
}

module.exports = { publishPost, resolveMediaUrls, explainFailure, maybeLive, markFailed, PLATFORM_LABELS }
