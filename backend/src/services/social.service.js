/**
 * Official connections: the customer signs in on Instagram or LinkedIn itself,
 * and posts go out through a provider. No cookie, no browser, no account risk.
 *
 * One PlatformAccount can hold both this connection (externalAccountId) and a
 * session cookie. Publishing prefers this one.
 */
const crypto = require('crypto')
const commentDm = require('./commentDm.service')
const keys = require('./socialKeys.service')
const Post = require('../models/Post')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const { PLANS } = require('../config/constants')
const { PLATFORM_LABELS, maybeLive, markFailed } = require('./posting.service')
const { alertOwner } = require('./alert.service')
const logger = require('../utils/logger')

/** X is left out: it charges for every call, so it needs a price of its own first. */
const DIRECT_PLATFORMS = ['instagram', 'linkedin']

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

/** The platforms this customer may connect by signing in there. */
const directPlatforms = async (user) =>
  (user.socialKey || (keys.isEntitled(user) && await keys.hasKeys()) ? DIRECT_PLATFORMS : [])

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
  const provider = user.socialProfileId && await keys.clientFor(user._id)
  if (!provider) return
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
  if (!DIRECT_PLATFORMS.includes(platform) || !(await keys.hasKeys())) throw fail('This platform cannot be connected this way yet.', 400)
  if (!user.socialKey) {
    if (!keys.isEntitled(user)) throw fail('Connecting this way is part of the paid plans. Upgrade to use it.', 403)
    const key = await keys.assign(user._id)
    if (!key) {
      alertOwner('A customer could not connect, every Zernio key is full', 'Add a key or raise the places of one, on the admin page.')
      throw fail('New connections are paused for a short while. Please try again later.', 503)
    }
    Object.assign(user, { socialKey: key, socialProfileId: null })
  }
  const provider = await keys.clientFor(user._id)
  if (!provider) throw new Error('The key of this customer is missing')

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
  if (!account.externalAccountId) return
  const provider = await keys.clientFor(account.user)
  // Without a key there is nobody left to tell
  if (!provider) return
  // Its waiting posts come back first, so none can go out from a removed account
  const waiting = await Post.find({ platformAccountId: account._id, status: 'scheduled', publishKey: { $ne: null } })
  for (const post of waiting) {
    await takeBack(post).catch((err) => {
      throw err.statusCode === 409
        ? fail('A post is about to go out from this account. Please disconnect it in a few minutes.', 409)
        : err
    })
  }
  await commentDm.removeAll(account, provider)
  await provider.removeAccount(account.externalAccountId)
}

// ─── Taking a key away ────────────────────────────────────────────────────────

/** The provider does not accept the key any more, so nothing can be asked or stopped. */
const isDeadKey = (err) => [401, 403].includes(err.httpStatus)

/** Posts the provider holds and we can no longer reach. They may still go out. */
const letGoOfPosts = async (account) => {
  const label = PLATFORM_LABELS[account.platform]
  const held = await Post.find({ platformAccountId: account._id, status: { $in: ['scheduled', 'publishing'] }, publishKey: { $ne: null } })
  for (const post of held) {
    await markFailed(post, `Your ${label} connection ended while this post was waiting to go out, so it may still appear. Look on ${label} before you post it again.`)
  }
  return held.length
}

/**
 * Disconnects a customer's official accounts and gives their places back. With
 * isForced also when the key is dead. The customer can connect again afterwards.
 */
const releaseKey = async (userId, { isForced = false } = {}) => {
  let unsure = 0
  const accounts = await PlatformAccount.find({ user: userId, externalAccountId: { $ne: null } }).select('+encryptedCredentials')
  for (const account of accounts) {
    try {
      await disconnect(account)
    } catch (err) {
      const cause = err.cause || err
      if (!isDeadKey(cause)) throw err.statusCode ? err : fail('Zernio did not answer, so nothing was changed for this account. Please try again in a moment.', 502)
      if (!isForced) throw Object.assign(fail('Zernio no longer accepts the key of this customer, so waiting posts cannot be stopped.', 409), { details: { canForce: true } })
      unsure += await letGoOfPosts(account)
    }
    // A cookie for the same account stays usable
    Object.assign(account, { externalAccountId: null, needsReconnect: false, isActive: account.isActive && Boolean(account.encryptedCredentials) })
    await account.save()
  }
  await keys.unassign(userId)
  logger.info('Posting key taken from a customer', { userId, accounts: accounts.length, unsure })
  return { disconnected: accounts.length, unsure }
}

/**
 * Every hour, and when a plan changes: customers whose plan ended give their
 * places back, paying ones without a key get one.
 */
const sweepKeys = async () => {
  if (process.env.DISABLE_PLAN_CHECKS !== 'true') {
    const ended = await User.find({ plan: 'free', socialKey: { $ne: null } }).select('_id socialKey')
    for (const user of ended) {
      if (await keys.isPinned(user._id)) continue
      await releaseKey(user._id).catch((err) => logger.warn('Key not taken back yet', { userId: user._id, err: err.message }))
    }
  }
  // One that could not be reached when its customer was suspended
  for (const userId of await suspendedUsers()) await commentDm.pauseAll(userId)
  return keys.assignWaiting()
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

/**
 * The account a post may go out from, or null. Checked before every post: it
 * must still work and must still belong to this customer, whatever our own
 * records say.
 */
const findWorkingAccount = async (post, provider) => {
  if (!provider) return null
  const [user, account] = await Promise.all([
    User.findById(post.user).select('socialProfileId'),
    PlatformAccount.findOne({ _id: post.platformAccountId, user: post.user, platform: post.platform, isActive: true }),
  ])
  if (!account?.externalAccountId || !user?.socialProfileId) return null

  let remote
  try {
    remote = await provider.getAccount(account.externalAccountId)
  } catch (err) {
    if (err.httpStatus !== 404) throw err
  }
  const isTheirs = remote?.ownerId === user.socialProfileId && remote.platform === post.platform
  if (isTheirs && remote.isWorking) return account

  if (remote && !isTheirs) logger.error('Account belongs to another profile, nothing sent', { postId: post._id })
  account.needsReconnect = true
  await account.save()
  return null
}

const create = async (provider, post, account, { isRetry }) => {
  try {
    return await provider.createPost({
      key: post.publishKey,
      accountId: account.externalAccountId,
      platform: post.platform,
      text: textOf(post),
      mediaUrls: post.mediaUrls,
      isStory: post.postType === 'story',
      at: post.queuedFor,
    })
  } catch (err) {
    // An earlier try did go through, we only missed the answer
    const isOurs = isRetry && err.code === 'duplicate_content' && err.details?.existingPostId
    if (isOurs) return err.details.existingPostId
    throw err
  }
}

const send = async (post) => {
  const provider = await keys.clientFor(post.user)
  const account = await findWorkingAccount(post, provider)
  // On a second try the first one may have worked before the connection ended
  if (!account) return markFailed(post, post.submittedAt ? maybeLive(post.platform) : reconnectMessage(post.platform))

  const isRetry = Boolean(post.submittedAt)
  post.submittedAt ||= new Date()
  await post.save()

  try {
    post.externalPostId = await create(provider, post, account, { isRetry })
  } catch (err) {
    if (!err.refused) throw err
    if (!isRetry) post.submittedAt = null
    if (isBusy(err)) {
      await post.save()
      throw err
    }
    logger.error('Post refused', { postId: post._id, code: err.code, err: err.message })
    return markFailed(post, explainRefusal(err, post.platform))
  }
  await post.save()
}

const settle = async (post, provider) => {
  const result = await provider.getPost(post.externalPostId)
  if (result.state === 'published') {
    post.status = 'published'
    post.publishedAt = result.publishedAt || new Date()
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
  // Already with the provider, which sends it on time by itself. All that is
  // left is to collect the result, and checkDirectPosts does that
  const queued = await Post.findOneAndUpdate(
    { _id: postId, status: 'scheduled', publishKey: { $ne: null } },
    { $set: { status: 'publishing', claimedAt: new Date(), submittedAt: new Date() }, $inc: { automationAttempts: 1 } }
  )
  if (queued) return

  const post = await Post.findOneAndUpdate(
    { _id: postId, status: { $in: ['scheduled', 'draft'] }, publishKey: null, handover: null },
    {
      $set: {
        status: 'publishing', publishKey: crypto.randomUUID(), claimedAt: new Date(),
        submittedAt: null, externalPostId: null, queuedFor: null,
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
        const provider = await keys.clientFor(post.user)
        if (!provider) {
          await markFailed(post, maybeLive(post.platform))
          continue
        }
        if (age > STOP_WAITING_MS) {
          // Otherwise it could still go out days later, next to the user's own second try
          await provider.deletePost(post.externalPostId).catch((err) => {
            logger.warn('Could not cancel an unanswered post', { postId: post._id, code: err.code, err: err.message })
          })
          await markFailed(post, maybeLive(post.platform))
        } else await settle(post, provider)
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

// ─── Ahead of time ────────────────────────────────────────────────────────────
//
// A scheduled post is given to the provider as soon as possible, so it goes out
// on time even when our server is asleep or down. Until then nothing depends on
// it: a post that could not be given ahead is sent from here when it is due.

/** Closer than this, our own schedule is just as quick */
const QUEUE_LEAD_MS = 5 * 60_000
const QUEUE_AGAIN_MS = 30 * 60_000
const QUEUE_BATCH = 20
/** The provider promises to stop a post up to a minute before its time */
const LOCKED_MS = 90_000

const NOT_QUEUED = { publishKey: null, queuedFor: null, externalPostId: null }

const queuePost = async (post, now) => {
  const isRetry = Boolean(post.publishKey)
  // Taken only if it is still as we read it. An edit in between wins
  const claimed = await Post.findOneAndUpdate(
    { _id: post._id, status: 'scheduled', handover: null, publishKey: post.publishKey, claimedAt: post.claimedAt, scheduledAt: post.scheduledAt },
    { $set: { claimedAt: new Date(now), ...(!isRetry && { publishKey: crypto.randomUUID(), queuedFor: post.scheduledAt }) } },
    { new: true }
  )
  if (!claimed) return
  const mine = { _id: claimed._id, publishKey: claimed.publishKey }

  try {
    const provider = await keys.clientFor(claimed.user)
    const account = await findWorkingAccount(claimed, provider)
    if (!account) {
      if (!isRetry) await Post.updateOne(mine, { $set: NOT_QUEUED })
      return
    }
    const externalPostId = await create(provider, claimed, account, { isRetry })
    const { matchedCount } = await Post.updateOne(mine, { $set: { externalPostId } })
    // Deleted or changed while we were asking
    if (!matchedCount) await provider.deletePost(externalPostId)
  } catch (err) {
    logger.warn('Post not given ahead, it stays on our own schedule', { postId: post._id, code: err.code, err: err.message })
    // No clear answer keeps the key, so the next try asks about the same post
    const isUnclear = !err.refused || ['idempotency_conflict', 'idempotency_key_reused'].includes(err.code)
    if (!isUnclear) await Post.updateOne({ ...mine, externalPostId: null }, { $set: NOT_QUEUED })
  }
}

/** Nothing goes out for an account that we have suspended. */
const suspendedUsers = () => User.distinct('_id', { isActive: false })

/** Every minute: give waiting posts to the provider. */
const queuePosts = async (now = Date.now()) => {
  const accounts = await PlatformAccount.distinct('_id', {
    isActive: true, externalAccountId: { $ne: null }, needsReconnect: { $ne: true },
  })
  const posts = await Post.find({
    status: 'scheduled',
    platformAccountId: { $in: accounts },
    user: { $nin: await suspendedUsers() },
    externalPostId: null,
    handover: null,
    scheduledAt: { $gt: new Date(now + QUEUE_LEAD_MS) },
    $or: [
      { claimedAt: null },
      { publishKey: null, claimedAt: { $lt: new Date(now - QUEUE_AGAIN_MS) } },
      { publishKey: { $ne: null }, claimedAt: { $lt: new Date(now - RESEND_AFTER_MS) } },
    ],
  }).sort({ scheduledAt: 1 }).limit(QUEUE_BATCH)
  for (const post of posts) await queuePost(post, now)
}

/**
 * Before a scheduled post is changed, deleted or sent early. Afterwards it is
 * only here, and it is not given away again until claimedAt is cleared, which
 * saving the post does. Throws when the post can no longer be stopped: saying
 * "deleted" about a post that still goes out is the one thing to avoid.
 */
const takeBack = async (post) => {
  const current = await Post.findOneAndUpdate(
    { _id: post._id, status: 'scheduled' }, { $set: { claimedAt: new Date() } }, { new: true }
  )
  const tooLate = () => fail('This post is going out right now, so it can no longer be changed here.', 409)
  if (!current) throw tooLate()
  if (current.handover) {
    // Only the customer can take it out of the platform's own scheduler
    const label = PLATFORM_LABELS[current.platform]
    throw fail(`${label} may already be holding this post. Open it on the Schedule page, so it can be removed from ${label} first.`, 409)
  }

  if (current.publishKey) {
    if (current.queuedFor - Date.now() < LOCKED_MS) throw tooLate()
    try {
      const provider = await keys.clientFor(current.user)
      if (!provider) throw new Error('This customer has no key any more')
      let id = current.externalPostId
      if (!id) {
        // We never heard back. The same key tells us which post it became
        const account = await findWorkingAccount(current, provider)
        if (!account) throw new Error('No working account to ask with')
        id = await create(provider, current, account, { isRetry: true })
      }
      const remote = await provider.getPost(id).catch((err) => {
        if (err.httpStatus !== 404) throw err
      })
      if (remote && !remote.canCancel) throw tooLate()
      if (remote) await provider.deletePost(id)
    } catch (err) {
      if (err.statusCode) throw err
      logger.warn('Could not take a post back', { postId: post._id, code: err.code, err: err.message })
      throw Object.assign(fail('We could not change this post just now, so it is still scheduled as before. Please try again in a moment.', 503), { cause: err })
    }
    await Post.updateOne({ _id: post._id, publishKey: current.publishKey }, { $set: NOT_QUEUED })
  }

  Object.assign(post, NOT_QUEUED, { claimedAt: null })
  // It was changed in the database, not in the copy the caller is about to save
  post.markModified('claimedAt')
}

/** Which job sends a post. Only cookie accounts need an instance with a browser. */
const publishJobFor = async (post) => {
  // It must never also go out through a browser
  if (post.publishKey) return 'publish-direct'
  const isDirect = await PlatformAccount.exists({ _id: post.platformAccountId, externalAccountId: { $ne: null } })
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
  const provider = DIRECT_PLATFORMS.includes(platform) && await keys.clientFor(user._id)
  if (!provider) return []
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
  const provider = account && await keys.clientFor(user._id)
  if (!provider) throw fail('This post cannot be answered from PostFlow.', 404)
  const comment = (await provider.listComments({ accountId: account.externalAccountId, postId: post.externalPostId }))
    .find((c) => c.id === commentId)
  if (!comment) throw fail('That comment is no longer there.', 404)
  return { post, comment, provider }
}

const answerComment = async (user, { postId, commentId, text }) => {
  const { post, comment, provider } = await findComment(user, postId, commentId)
  // Their list can be minutes old, so a double click is stopped by the key instead
  if (isAnswered(comment)) throw fail('You have already answered this comment.', 409)
  const key = crypto.createHash('sha256').update(`${commentId}\n${text}`).digest('hex')
  const id = await provider.replyToComment({ key, commentId, text })
  logger.info('Comment answered', { postId: post._id, platform: post.platform })
  return id
}

module.exports = {
  directPlatforms, hasRoomFor, noRoomMessage, connect, syncAccounts, disconnect,
  publishDirect, checkDirectPosts, publishJobFor, queuePosts, takeBack, textOf,
  waitingComments, findComment, answerComment, releaseKey, sweepKeys, suspendedUsers,
}
