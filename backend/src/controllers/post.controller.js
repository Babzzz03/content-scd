const { canRun, findSiblings } = require('../services/accountHealth.service')
const OutreachComment = require('../models/OutreachComment')
const { DAILY_LIMITS, cleanPostUrl, leftToday, wasAnswered } = require('../services/outreachComments.service')
const Post = require('../models/Post')
const { publishPost } = require('../services/posting.service')
const { takeBack } = require('../services/social.service')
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

  const wasScheduled = post.status === 'scheduled'
  const allowed = ['content', 'hashtags', 'scheduledAt', 'status', 'postType', 'threadParts', 'platformAccountId']
  allowed.forEach((field) => {
    if (req.body[field] !== undefined) post[field] = req.body[field]
  })
  if (req.body.scheduledAt) post.scheduledAt = new Date(req.body.scheduledAt)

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

// ── Comment under other people's posts ────────────────────────────────────────

/** What the user can pick, and what the browser calls it. */
const TARGETS = { 'post-url': 'post', handle: 'account', account: 'account', hashtag: 'hashtag', topic: 'topic', recent: 'recent', trending: 'trending' }

const engageNow = async (req, res) => {
  const { platform, platformAccountId, replyText, repeatCount, tone, delayBetween } = req.body
  const topic = String(req.body.topic || '').trim()
  const targetType = TARGETS[req.body.targetType || 'topic']
  if (!platform || !topic || !replyText) return badRequest(res, 'platform, topic and replyText are required')
  if (!DAILY_LIMITS[platform]) return badRequest(res, `Automatic replies are not available on ${PLATFORM_LABELS[platform] || 'this platform'}. You can still write one here and paste it yourself.`)
  if (!targetType) return badRequest(res, 'Choose what to reply to')
  // Whatever is trending is mostly news, politics and arguments
  if (platform === 'x' && targetType === 'trending') return badRequest(res, 'Choose a topic, hashtag or account to reply to on X')

  const account = await PlatformAccount.findOne({ _id: platformAccountId, user: req.user._id, platform, isActive: true }).select('+encryptedCredentials')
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
  const verdict = canRun(account, { kind: 'comment', siblings: await findSiblings(platform, account.username) })
  if (!verdict.ok) return badRequest(res, verdict.reason)
  const left = await leftToday(account)
  if (!left) return badRequest(res, `You have reached today's limit of ${DAILY_LIMITS[platform]} comments. It protects your account.`)

  let postUrl
  if (targetType === 'post') {
    postUrl = cleanPostUrl(platform, topic)
    if (!postUrl) return badRequest(res, `That is not the link of a post on ${PLATFORM_LABELS[platform]}`)
    if (await wasAnswered(account, postUrl)) return badRequest(res, 'You have already replied to this post')
  }
  const count = targetType === 'post' ? 1 : Math.min(Math.max(Math.floor(Number(repeatCount)) || 1, 1), 10, left)

  const BrandVoice = require('../models/BrandVoice')
  const brandVoiceDoc = await BrandVoice.activeFor(req.user._id).lean()
  const niche = brandVoiceDoc?.industry || brandVoiceDoc?.targetAudience || topic

  const { getAgenda } = require('../jobs/agenda')
  await getAgenda().now('engage', {
    platform,
    // Only the id. The queue lives in MongoDB, so a cookie here would sit there
    // in plain text until an instance with a browser runs the job.
    platformAccountId: String(account._id),
    // The user may switch to another brand before the job runs
    brandVoiceId: brandVoiceDoc && String(brandVoiceDoc._id),
    postType: 'engage',
    // Instagram has no word search, so a topic there is its hashtag
    ...(platform === 'instagram' && targetType === 'topic'
      ? { targetType: 'hashtag', topic: topic.replace(/[^\p{L}\p{N}_]/gu, '') }
      : { targetType, topic }),
    postUrl,
    niche,
    content: replyText,
    tone,
    repeatCount: count,
    delayBetween: Math.max(Number(delayBetween) || 15000, platform === 'x' ? 15000 : 5000),
  })

  ok(res, { message: 'Engagement queued', repeatCount: count })
}

/** Every comment sent for the user, so they can check them and delete any they dislike. */
const listOutreach = async (req, res) => {
  const { platform } = req.query
  if (!DAILY_LIMITS[platform]) return badRequest(res, 'Choose X or Instagram')
  const [comments, accounts] = await Promise.all([
    OutreachComment.find({ user: req.user._id, platform }).sort({ createdAt: -1 }).limit(50).select('text postUrl replyUrl isConfirmed createdAt').lean(),
    PlatformAccount.find({ user: req.user._id, platform, isActive: true }).select('+encryptedCredentials'),
  ])
  const account = accounts.find((a) => a.encryptedCredentials)
  // Being between two runs is normal. Only a warning from the platform is worth showing
  const isPaused = account && account.health !== 'active'
  const verdict = isPaused ? canRun(account, { kind: 'comment' }) : { ok: true }
  ok(res, {
    comments,
    limit: DAILY_LIMITS[platform],
    left: account ? await leftToday(account) : null,
    pausedReason: verdict.ok ? null : verdict.reason,
  })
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

module.exports = { listPosts, createPost, getPost, updatePost, deletePost, publishNow, engageNow, listOutreach, getStats }
