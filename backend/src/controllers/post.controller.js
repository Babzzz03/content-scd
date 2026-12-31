const { canRun, findSiblings } = require('../services/accountHealth.service')
const { DAILY_LIMIT, leftToday } = require('../services/outreachComments.service')
const Post = require('../models/Post')
const { publishPost } = require('../services/posting.service')
const { takeBack } = require('../services/social.service')
const handover = require('../services/handover.service')
const { ok, created, notFound, badRequest, forbidden } = require('../utils/apiResponse')
const { hasFeature } = require('../middleware/plan.middleware')
const PlatformAccount = require('../models/PlatformAccount')
const { isValidPlatform } = require('../utils/helpers')
const { cloudinary } = require('../middleware/upload.middleware')

// ── Publishing checks ─────────────────────────────────────────────────────────

const PLATFORM_LABELS = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram' }

/**
 * The account a post will be published from. Drafts may not have one yet, so
 * fall back to the user's account on that platform when there is no doubt which.
 */
const resolveAccountId = async (userId, platform, accountId) => {
  const filter = { user: userId, platform, isActive: true }
  if (accountId) filter._id = accountId
  const accounts = await PlatformAccount.find(filter).select('externalAccountId').lean()
  // A cookie for one handle and an official connection for another may both be
  // there. The official one is the one meant for publishing
  const official = accounts.filter((a) => a.externalAccountId)
  const choices = official.length ? official : accounts
  return choices.length === 1 ? choices[0]._id : null
}

const noAccountMessage = (platform) =>
  `Connect your ${PLATFORM_LABELS[platform]} account in Settings before scheduling or publishing.`

/** The rest describe what really happened to a post, so only the server sets them. */
const USER_STATUSES = ['draft', 'scheduled']

/** A post the user sends again starts over, with its old failure cleared. */
const clearFailure = (post) => {
  post.automationAttempts = 0
  post.automationError = null
  post.submittedAt = null
  post.publishKey = null
  post.queuedFor = null
  post.externalPostId = null
  post.claimedAt = null
  post.handover = null
  post.handoverAt = null
}

const NO_SCHEDULING = 'Your plan does not include scheduling or publishing. Upgrade to send posts, or save this as a draft.'

// ── List posts ────────────────────────────────────────────────────────────────

const listPosts = async (req, res) => {
  const { platform, status, page = 1, limit = 20 } = req.query
  const filter = { user: req.user._id }
  if (platform && isValidPlatform(platform)) filter.platform = platform
  if (status) filter.status = status

  const total = await Post.countDocuments(filter)
  const posts = await Post.find(filter)
    .sort({ scheduledAt: -1, createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(Number(limit))
    .lean()

  ok(res, { posts, total, page: Number(page), pages: Math.ceil(total / limit) })
}

// ── Create post ───────────────────────────────────────────────────────────────

const createPost = async (req, res) => {
  const { platform, content, postType, scheduledAt, platformAccountId } = req.body

  if (!isValidPlatform(platform)) return badRequest(res, 'Invalid platform')
  if (!content || !content.trim()) return badRequest(res, 'Post content is required')

  // FormData sends JSON-encoded arrays as strings — parse them
  const parseJsonField = (val) => {
    if (!val) return []
    if (Array.isArray(val)) return val
    try { return JSON.parse(val) } catch { return [] }
  }

  const hashtags = parseJsonField(req.body.hashtags)
  const threadParts = parseJsonField(req.body.threadParts)

  // Cloudinary returns the secure URL in f.path (set by multer-storage-cloudinary)
  const mediaUrls = (req.files || []).map((f) => f.path)

  // Honour explicit status from body; fall back to scheduledAt heuristic
  const explicitStatus = req.body.status
  const status = USER_STATUSES.includes(explicitStatus)
    ? explicitStatus
    : (scheduledAt ? 'scheduled' : 'draft')

  // Refuse now rather than say "scheduled" and fail silently when the time comes
  let accountId = platformAccountId
  if (status === 'scheduled') {
    if (handover.isTooSoon(platform, scheduledAt)) return badRequest(res, handover.tooSoonMessage(platform))
    const canSchedule = hasFeature(req.user, 'scheduling')
    accountId = canSchedule && await resolveAccountId(req.user._id, platform, platformAccountId)
    if (!accountId) {
      // The upload has already reached Cloudinary by this point
      for (const f of req.files || []) {
        cloudinary.uploader.destroy(f.filename, { resource_type: f.mimetype.startsWith('video/') ? 'video' : 'image' }).catch(() => {})
      }
      return canSchedule ? badRequest(res, noAccountMessage(platform)) : forbidden(res, NO_SCHEDULING)
    }
  }

  const post = await Post.create({
    user: req.user._id,
    platform,
    platformAccountId: accountId || undefined,
    content: content.trim(),
    hashtags,
    mediaUrls,
    postType: postType || 'standard',
    threadParts,
    scheduledAt: scheduledAt ? new Date(scheduledAt) : undefined,
    status,
    generatedBy: req.body.generatedBy || 'user',
  })

  // Increment usage counter
  req.user.usage.postsThisMonth += 1
  await req.user.save()

  created(res, { post }, `Post ${status === 'scheduled' ? 'scheduled' : 'saved as draft'}`)
}

// ── Get one post ──────────────────────────────────────────────────────────────

const getPost = async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, user: req.user._id })
  if (!post) return notFound(res, 'Post not found')
  ok(res, { post })
}

// ── Update post ───────────────────────────────────────────────────────────────

const updatePost = async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, user: req.user._id })
  if (!post) return notFound(res, 'Post not found')
  if (['published', 'publishing'].includes(post.status)) {
    return badRequest(res, 'Cannot edit a published post')
  }

  // The user looked and found the post we could not confirm
  if (req.body.status === 'published' && post.status === 'failed' && post.submittedAt) {
    post.status = 'published'
    post.publishedAt = post.submittedAt
    post.automationError = null
    await post.save()
    return ok(res, { post }, 'Post marked as published')
  }
  if (req.body.status !== undefined && !USER_STATUSES.includes(req.body.status)) {
    return badRequest(res, 'Invalid status')
  }
  if (req.body.content !== undefined && !String(req.body.content ?? '').trim()) {
    return badRequest(res, 'Post content is required')
  }

  const wasScheduled = post.status === 'scheduled'
  const allowed = ['content', 'hashtags', 'scheduledAt', 'status', 'postType', 'threadParts', 'platformAccountId']
  allowed.forEach((field) => {
    if (req.body[field] !== undefined) post[field] = req.body[field]
  })
  if (req.body.scheduledAt) post.scheduledAt = new Date(req.body.scheduledAt)
  if (post.status === 'scheduled' && req.body.scheduledAt && handover.isTooSoon(post.platform, post.scheduledAt)) {
    return badRequest(res, handover.tooSoonMessage(post.platform))
  }

  if (post.status === 'scheduled') {
    if (!hasFeature(req.user, 'scheduling')) return forbidden(res, NO_SCHEDULING)
    post.platformAccountId = await resolveAccountId(req.user._id, post.platform, post.platformAccountId)
    if (!post.platformAccountId) return badRequest(res, noAccountMessage(post.platform))
  }
  // Last, when nothing else can refuse the change
  if (wasScheduled) await takeBack(post)
  if (post.isModified('status')) clearFailure(post)

  await post.save()
  ok(res, { post }, 'Post updated')
}

// ── Delete post ───────────────────────────────────────────────────────────────

const deletePost = async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, user: req.user._id })
  if (!post) return notFound(res, 'Post not found')
  if (post.status === 'scheduled') await takeBack(post)
  await post.deleteOne()

  // Clean up Cloudinary assets (fire-and-forget)
  if (post.mediaUrls?.length) {
    post.mediaUrls.forEach((url) => {
      // Extract public_id from the Cloudinary URL
      const match = url.match(/\/postflow\/uploads\/(.+?)(?:\.[^.]+)?$/)
      if (match) {
        const publicId = `postflow/uploads/${match[1]}`
        cloudinary.uploader.destroy(publicId, { resource_type: url.includes('/video/upload/') ? 'video' : 'image' }).catch(() => {})
      }
    })
  }

  ok(res, {}, 'Post deleted')
}

// ── Publish now ───────────────────────────────────────────────────────────────

const publishNow = async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, user: req.user._id })
  if (!post) return notFound(res, 'Post not found')
  if (post.status === 'published') return badRequest(res, 'Post is already published')
  if (post.status === 'publishing') return badRequest(res, 'This post is already being published')
  if (handover.isOwnBrowserOnly(post.platform)) {
    return badRequest(res, `Posting to ${PLATFORM_LABELS[post.platform]} works from Chrome on your computer, with the newest PostFlow extension.`)
  }

  const accountId = await resolveAccountId(req.user._id, post.platform, post.platformAccountId)
  if (!accountId) return badRequest(res, noAccountMessage(post.platform))
  post.platformAccountId = accountId
  if (post.status === 'scheduled') await takeBack(post)
  if (post.status === 'failed') {
    post.status = 'scheduled'
    clearFailure(post)
  }
  await post.save()

  const { getAgenda } = require('../jobs/agenda')
  const { publishJobFor } = require('../services/social.service')
  await getAgenda().now(await publishJobFor(post), { postId: post._id })
  ok(res, { message: 'Publishing queued' }, 'Publishing in progress')
}

// ── The platform's own scheduler (filled in by the browser extension) ─────────

const listHandovers = async (req, res) => ok(res, await handover.listHandovers(req.user._id))

const startHandover = async (req, res) => ok(res, await handover.startHandover(req.user._id, req.params.id, { isNow: req.body.isNow === true }))

const setHandover = async (req, res) =>
  ok(res, { post: await handover.setHandover(req.user._id, req.params.id, req.body) })

// ── Engage (reply to top posts on a topic via Playwright) ─────────────────────

const engageNow = async (req, res) => {
  const { platform, platformAccountId, topic, replyText, repeatCount = 1, tone, delayBetween, targetType } = req.body
  if (!platform || !topic || !replyText) return badRequest(res, 'platform, topic and replyText are required')
  if (handover.isOwnBrowserOnly(platform)) return badRequest(res, "This no longer works on X. Use “Comment on other people's posts” instead: PostFlow writes, and you paste.")

  const account = await PlatformAccount.findOne({ _id: platformAccountId, user: req.user._id }).select('+encryptedCredentials')
  if (!account) return notFound(res, 'Platform account not found')

  const { decryptObject } = require('../services/encryption.service')
  let cookie
  try {
    cookie = decryptObject(account.encryptedCredentials)
  } catch {
    return badRequest(res, "Commenting on other people's posts needs your session cookie. Add it in Settings, then try again")
  }
  if (!cookie) return badRequest(res, "Commenting on other people's posts needs your session cookie. Add it in Settings, then try again")

  // Said now rather than left to fail in the queue, where nobody would see why
  if (platform === 'instagram') {
    const verdict = canRun(account, { kind: 'comment', siblings: await findSiblings(platform, account.username) })
    if (!verdict.ok) return badRequest(res, verdict.reason)
    if (!(await leftToday(account._id))) return badRequest(res, `You have reached today's limit of ${DAILY_LIMIT} comments. It protects your account.`)
  }

  const BrandVoice = require('../models/BrandVoice')
  const brandVoiceDoc = await BrandVoice.findOne({ user: req.user._id }).lean()
  const niche = brandVoiceDoc?.industry || brandVoiceDoc?.targetAudience || topic

  const { getAgenda } = require('../jobs/agenda')
  await getAgenda().now('engage', {
    platform,
    // Only the id. The queue lives in MongoDB, so a cookie here would sit there
    // in plain text until an instance with a browser runs the job.
    platformAccountId: String(account._id),
    postType: 'engage',
    targetType: targetType || 'topic',
    topic,
    niche,
    content: replyText,
    tone,
    repeatCount: Math.min(Number(repeatCount), 10),
    delayBetween: delayBetween ? Number(delayBetween) : 5000,
  })

  ok(res, { message: 'Engagement queued', repeatCount })
}

// ── Dashboard stats ───────────────────────────────────────────────────────────

const getStats = async (req, res) => {
  const userId = req.user._id
  const [scheduled, drafts, published, failed] = await Promise.all([
    Post.countDocuments({ user: userId, status: 'scheduled' }),
    Post.countDocuments({ user: userId, status: 'draft' }),
    Post.countDocuments({ user: userId, status: 'published' }),
    Post.countDocuments({ user: userId, status: 'failed' }),
  ])
  ok(res, { scheduled, drafts, published, failed, total: scheduled + drafts + published + failed })
}

module.exports = { listPosts, createPost, getPost, updatePost, deletePost, publishNow, listHandovers, startHandover, setHandover, engageNow, getStats }
