/**
 * Official connections: the customer signs in on Instagram or LinkedIn itself,
 * and posts go out through a provider. No cookie, no browser, no account risk.
 *
 * One PlatformAccount can hold both this connection (externalAccountId) and a
 * session cookie. Publishing prefers this one. Comments and lead messages have
 * no official route, so they still need the cookie.
 */
const crypto = require('crypto')
const provider = require('./zernio.service')
const Post = require('../models/Post')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const { PLANS } = require('../config/constants')
const { PLATFORM_LABELS, maybeLive, markFailed } = require('./posting.service')
const logger = require('../utils/logger')

/** X is left out: it charges for every call, so it needs a price of its own first. */
const DIRECT_PLATFORMS = ['instagram', 'linkedin']

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

const directPlatforms = () => (provider.isConfigured() ? DIRECT_PLATFORMS : [])

// ─── Plan limit ───────────────────────────────────────────────────────────────

/** Counted in platforms, so adding a cookie to a connected account is not a second one. */
const hasRoomFor = async (user, platform) => {
  if (process.env.DISABLE_PLAN_CHECKS === 'true') return true
  const used = await PlatformAccount.distinct('platform', { user: user._id, isActive: true })
  return used.includes(platform) || used.length < (PLANS[user.plan]?.platforms || 1)
}

const noRoomMessage = (user) =>
  `Your plan allows ${PLANS[user.plan]?.platforms || 1} connected platform(s). Upgrade to add more.`

// ─── Connect ──────────────────────────────────────────────────────────────────

const attach = async (user, remote) => {
  // The provider says this account is on our customer's profile, so any other
  // row still pointing at it is out of date
  await PlatformAccount.updateMany(
    { externalAccountId: remote.id, user: { $ne: user._id } },
    { externalAccountId: null }
  )
  const details = {
    externalAccountId: remote.id,
    displayName: remote.displayName,
    profileImageUrl: remote.picture,
    needsReconnect: !remote.isWorking,
    isActive: true,
  }
  // By id first, because people rename their accounts
  const { matchedCount } = await PlatformAccount.updateOne(
    { user: user._id, externalAccountId: remote.id },
    { ...details, username: remote.username }
  )
  if (matchedCount) return
  await PlatformAccount.updateOne(
    { user: user._id, platform: remote.platform, username: remote.username },
    details,
    // A handle typed by hand for the cookie may differ in capitals
    { upsert: true, collation: { locale: 'en', strength: 2 } }
  )
}

/**
 * Bring our records in line with what is really connected.
 *
 * The browser coming back only tells us to look. Nothing in that address is
 * trusted, because anyone can type one.
 */
const syncAccounts = async (user) => {
  if (!user.socialProfileId) return
  const remote = (await provider.listAccounts(user.socialProfileId))
    .filter((a) => DIRECT_PLATFORMS.includes(a.platform))
  const isKnown = new Set(
    await PlatformAccount.distinct('externalAccountId', { user: user._id, isActive: true, externalAccountId: { $ne: null } })
  )
  const taken = new Set(remote.filter((a) => isKnown.has(a.id)).map((a) => a.platform))

  for (const account of remote) {
    if (!isKnown.has(account.id)) {
      // PostFlow uses one account per platform, and each extra one is billed
      if (taken.has(account.platform) || !(await hasRoomFor(user, account.platform))) {
        logger.warn('Extra account disconnected', { userId: user._id, platform: account.platform })
        await provider.removeAccount(account.id)
        continue
      }
      taken.add(account.platform)
    }
    await attach(user, account)
  }

  // Removed on the provider's side. A row that still has a cookie stays for that
  const gone = { user: user._id, externalAccountId: { $nin: [null, ...remote.map((a) => a.id)] } }
  await PlatformAccount.updateMany({ ...gone, encryptedCredentials: null }, { isActive: false })
  await PlatformAccount.updateMany(gone, { externalAccountId: null, needsReconnect: false })
}

/** Returns the address where this customer signs in, or null when already connected. */
const connect = async (user, platform) => {
  if (!directPlatforms().includes(platform)) throw fail('This platform cannot be connected this way yet.', 400)

  const profileId = await provider.ensureProfile(`postflow_${user._id}`)
  if (user.socialProfileId !== profileId) {
    await User.updateOne({ _id: user._id }, { socialProfileId: profileId })
    user.socialProfileId = profileId
  }

  // They may have approved it earlier and closed the tab before coming back
  await syncAccounts(user)
  const current = await PlatformAccount.findOne({
    user: user._id, platform, isActive: true, externalAccountId: { $ne: null },
  })
  if (current && !current.needsReconnect) return null
  if (!(await hasRoomFor(user, platform))) throw fail(noRoomMessage(user), 403)

  const authUrl = await provider.startConnection({
    profileId,
    platform,
    reconnectId: current?.externalAccountId,
    redirectUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?from=${platform}`,
  })
  if (!authUrl) await syncAccounts(user)
  return authUrl
}

/** Told to the provider first: if that fails, the user must still see it as connected. */
const disconnect = async (account) => {
  if (account.externalAccountId) await provider.removeAccount(account.externalAccountId)
}

// ─── Publish ──────────────────────────────────────────────────────────────────
//
// A direct post stays "publishing" from the moment it is taken until its result
// is known, and keeps one retry key the whole time. Asking again with the same
// key can never make a second post, so a timeout, a restart or a crash all have
// the same cure: checkDirectPosts simply asks again.

const RESEND_AFTER_MS = 2 * 60_000
const STOP_SENDING_MS = 30 * 60_000
/** Instagram's own temporary errors are tried again for hours before they count. */
const STOP_WAITING_MS = 24 * 60 * 60_000

const reconnectMessage = (platform) =>
  `Your ${PLATFORM_LABELS[platform]} connection has ended. Reconnect it in Settings, then try again.`

const explainRefusal = (err, platform) => {
  const label = PLATFORM_LABELS[platform]
  if (/^account_(disconnected|reconnect|not_found|mismatch|read_only)/.test(err.code) || /reconnect|token/i.test(err.message)) return reconnectMessage(platform)
  if (err.code === 'account_restricted') return `${label} is not accepting posts from this account. Open ${label} to see why, then try again.`
  if (err.code === 'duplicate_content') return `This same post already went to ${label} in the last 24 hours. Change the words or the picture to send it again.`
  if (platform === 'instagram' && /media/i.test(`${err.code} ${err.message}`)) return 'Instagram could not use the picture or video. Try a different one.'
  return `${label} did not accept the post. Change it a little and try again.`
}

/** Refused for now, not for good: too many requests, or billing on our side. */
const isBusy = (err) => [402, 429].includes(err.httpStatus) || err.code === 'idempotency_conflict'

const textOf = (post) => {
  const tags = (post.hashtags || []).map((h) => `#${h.replace(/^#/, '')}`).join(' ')
  return tags ? `${post.content}\n\n${tags}` : post.content
}

const send = async (post) => {
  const [user, account] = await Promise.all([
    User.findById(post.user).select('socialProfileId'),
    PlatformAccount.findOne({ _id: post.platformAccountId, user: post.user, platform: post.platform, isActive: true }),
  ])
  if (!account?.externalAccountId || !user?.socialProfileId) return markFailed(post, reconnectMessage(post.platform))

  // Checked before every post: the account must still work and must still
  // belong to this customer, whatever our own records say
  let remote
  try {
    remote = await provider.getAccount(account.externalAccountId)
  } catch (err) {
    if (err.httpStatus !== 404) throw err
  }
  const isTheirs = remote?.ownerId === user.socialProfileId && remote.platform === post.platform
  if (!isTheirs || !remote.isWorking) {
    if (remote && !isTheirs) logger.error('Account belongs to another profile, nothing sent', { postId: post._id })
    account.needsReconnect = true
    await account.save()
    // On a second try the first one may have worked before the connection ended
    return markFailed(post, post.submittedAt ? maybeLive(post.platform) : reconnectMessage(post.platform))
  }

  const isRetry = Boolean(post.submittedAt)
  post.submittedAt ||= new Date()
  await post.save()

  try {
    post.externalPostId = await provider.createPost({
      key: post.publishKey,
      accountId: account.externalAccountId,
      platform: post.platform,
      text: textOf(post),
      mediaUrls: post.mediaUrls,
      isStory: post.postType === 'story',
    })
  } catch (err) {
    if (!err.refused) throw err
    if (isRetry && err.code === 'duplicate_content' && err.details?.existingPostId) {
      // The first try did go through, we only missed the answer
      post.externalPostId = err.details.existingPostId
    } else {
      if (!isRetry) post.submittedAt = null
      if (isBusy(err)) {
        await post.save()
        throw err
      }
      logger.error('Post refused', { postId: post._id, code: err.code, err: err.message })
      return markFailed(post, explainRefusal(err, post.platform))
    }
  }
  await post.save()
}

const settle = async (post) => {
  const result = await provider.getPost(post.externalPostId)
  if (result.state === 'published') {
    post.status = 'published'
    post.publishedAt = new Date()
    post.platformPostId = result.platformPostId
    post.postUrl = result.url
    post.automationError = null
    await post.save()
    await PlatformAccount.updateOne({ _id: post.platformAccountId }, { lastUsedAt: new Date(), lastError: null })
    logger.info('Post published', { postId: post._id, platform: post.platform })
  } else if (result.state === 'failed') {
    logger.error('Platform refused the post', { postId: post._id, err: result.error })
    post.submittedAt = null
    await markFailed(post, explainRefusal({ message: result.error }, post.platform))
  } else if (result.needsReconnect) {
    await PlatformAccount.updateOne({ _id: post.platformAccountId }, { needsReconnect: true })
  }
}

const publishDirect = async (postId) => {
  const post = await Post.findOneAndUpdate(
    { _id: postId, status: { $in: ['scheduled', 'draft'] } },
    {
      $set: {
        status: 'publishing', publishKey: crypto.randomUUID(), claimedAt: new Date(),
        submittedAt: null, externalPostId: null,
      },
      $inc: { automationAttempts: 1 },
    },
    { new: true }
  )
  if (!post) {
    logger.warn('publishDirect: post is gone, already sent or being sent', { postId })
    return
  }
  try {
    await send(post)
  } catch (err) {
    logger.warn('Could not send yet, asking again shortly', { postId, code: err.code, err: err.message })
  }
}

/** Every minute: collect results, and ask again for posts that got no answer. */
const checkDirectPosts = async (now = Date.now()) => {
  const posts = await Post.find({ status: 'publishing', publishKey: { $ne: null } }).sort({ claimedAt: 1 }).limit(100)
  for (const post of posts) {
    const age = now - post.claimedAt
    try {
      if (post.externalPostId) {
        if (age > STOP_WAITING_MS) await markFailed(post, maybeLive(post.platform))
        else await settle(post)
      } else if (age > STOP_SENDING_MS) {
        await markFailed(post, post.submittedAt
          ? maybeLive(post.platform)
          : 'Posting was not available for a while, so this post was not sent. Try again.')
      } else if (now - post.updatedAt > RESEND_AFTER_MS) {
        await send(post)
      }
    } catch (err) {
      // One post in trouble must not hold up the rest
      logger.warn('Could not check a post, trying again next time', { postId: post._id, code: err.code, err: err.message })
    }
  }
}

/** Which job sends a post. Only cookie accounts need an instance with a browser. */
const publishJobFor = async (post) => {
  const isDirect = provider.isConfigured() &&
    await PlatformAccount.exists({ _id: post.platformAccountId, externalAccountId: { $ne: null } })
  return isDirect ? 'publish-direct' : 'publish-post'
}

// ─── Comments ─────────────────────────────────────────────────────────────────

const COMMENT_POSTS = 5
const COMMENT_DAYS = 30

/** The account a published post went out from, when we can still act for it. */
const commentAccount = (post) => PlatformAccount.findOne({
  _id: post.platformAccountId, user: post.user, platform: post.platform, isActive: true, externalAccountId: { $ne: null },
})

const isAnswered = (comment) => comment.replies.some((r) => r.isOwner)

/** Comments still waiting for an answer, under the customer's latest posts. */
const waitingComments = async (user, platform) => {
  if (!directPlatforms().includes(platform)) return []
  const posts = await Post.find({
    user: user._id, platform, status: 'published', postType: { $ne: 'story' }, externalPostId: { $ne: null },
    publishedAt: { $gt: new Date(Date.now() - COMMENT_DAYS * 24 * 60 * 60_000) },
  }).sort({ publishedAt: -1 }).limit(COMMENT_POSTS)

  const found = await Promise.all(posts.map(async (post) => {
    const account = await commentAccount(post)
    if (!account) return []
    const comments = await provider.listComments({ accountId: account.externalAccountId, postId: post.externalPostId })
    return comments
      .filter((c) => !c.isOwner && c.canReply && !isAnswered(c))
      .map((c) => ({ id: c.id, text: c.text, author: c.author, createdAt: c.createdAt, postId: post._id, postText: post.content.slice(0, 120), postUrl: post.postUrl }))
  }))
  return found.flat().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
}

/**
 * Found again on the customer's own post, never taken from the request: the id
 * names the account that would speak, so a made-up one could answer as another
 * customer.
 */
const findComment = async (user, postId, commentId) => {
  const post = await Post.findOne({ _id: postId, user: user._id, status: 'published', externalPostId: { $ne: null } })
  const account = post && await commentAccount(post)
  if (!account) throw fail('This post cannot be answered from PostFlow.', 404)
  const comment = (await provider.listComments({ accountId: account.externalAccountId, postId: post.externalPostId }))
    .find((c) => c.id === commentId)
  if (!comment) throw fail('That comment is no longer there.', 404)
  return { post, comment }
}

const answerComment = async (user, { postId, commentId, text }) => {
  const { post, comment } = await findComment(user, postId, commentId)
  // Their list can be minutes old, so a double click is stopped by the key instead
  if (isAnswered(comment)) throw fail('You have already answered this comment.', 409)
  const key = crypto.createHash('sha256').update(`${commentId}\n${text}`).digest('hex')
  const id = await provider.replyToComment({ key, commentId, text })
  logger.info('Comment answered', { postId: post._id, platform: post.platform })
  return id
}

module.exports = {
  directPlatforms, hasRoomFor, noRoomMessage, connect, syncAccounts, disconnect,
  publishDirect, checkDirectPosts, publishJobFor,
  waitingComments, findComment, answerComment,
}
