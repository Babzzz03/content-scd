/**
 * Posts that wait on the platform itself.
 *
 * X and LinkedIn have their own schedulers. The browser extension fills one in,
 * in the customer's own browser, and from then on the platform sends the post
 * without us. An account with an official connection does not need this: its
 * posts are given ahead by social.service.js.
 *
 * Nothing here can see or cancel what the platform holds. So from the moment the
 * text is handed out the post counts as "unclear", and only an answer changes
 * that. No path sends a post that might also be waiting on the platform.
 */
const Post = require('../models/Post')
const PlatformAccount = require('../models/PlatformAccount')
const { textOf } = require('./social.service')
const { PLATFORM_LABELS, maybeLive } = require('./posting.service')
const logger = require('../utils/logger')

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/**
 * minLead leaves room for the extension's own time limit, so a post never comes
 * due while it is still being filled in. maxLead stays inside what each one takes.
 */
const SCHEDULERS = {
  x: { minLead: 6 * MINUTE, maxLead: 500 * DAY },
  linkedin: { minLead: 16 * MINUTE, maxLead: 88 * DAY },
}

/** Longer than the extension ever works on one post */
const IN_PROGRESS_MS = 5 * MINUTE
/** An edit that has just started wins from a handover */
const EDIT_MS = MINUTE

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

const isVideo = (url) => /\/video\/|\.(mp4|mov|webm)(\?|$)/i.test(url)

/** Why the platform's scheduler cannot take this post, or null when it can. */
const whyNot = (post, now = Date.now()) => {
  const limits = SCHEDULERS[post.platform]
  const label = PLATFORM_LABELS[post.platform]
  if (!limits) return `${label} has no scheduler that PostFlow can use.`
  if (post.postType === 'thread' || post.threadParts?.length > 1) return `${label} cannot schedule threads. PostFlow sends this one itself.`
  if (post.platform === 'linkedin' && post.mediaUrls.some(isVideo)) return 'PostFlow sends LinkedIn videos itself.'
  const lead = post.scheduledAt - now
  if (lead < limits.minLead) return `This is too soon for ${label}'s own scheduler. PostFlow sends this one itself.`
  if (lead > limits.maxLead) return `This is further ahead than ${label} accepts. Try again closer to the date.`
  return null
}

// ─── Handing over ─────────────────────────────────────────────────────────────

/** Gives out what to schedule, once. The answer is reported to setHandover. */
const startHandover = async (userId, postId, now = Date.now()) => {
  const post = await Post.findOne({ _id: postId, user: userId })
  if (!post) throw fail('Post not found', 404)
  const account = await PlatformAccount.findOne({
    _id: post.platformAccountId, user: userId, platform: post.platform, isActive: true, externalAccountId: null,
  })
  if (!account) throw fail('This post does not need to be handed over.', 409)
  const problem = whyNot(post, now)
  if (problem) throw fail(problem, 409)

  // Only while it is still exactly as we read it
  const claimed = await Post.findOneAndUpdate(
    {
      _id: post._id, status: 'scheduled', handover: null, publishKey: null,
      scheduledAt: post.scheduledAt, updatedAt: post.updatedAt,
      $or: [{ claimedAt: null }, { claimedAt: { $lt: new Date(now - EDIT_MS) } }],
    },
    { $set: { handover: 'unclear', handoverAt: new Date(now) } },
    { new: true }
  )
  if (!claimed) throw fail('This post is already being handled. Reload the page to see how it stands.', 409)
  return { text: textOf(claimed), mediaUrls: claimed.mediaUrls, at: claimed.scheduledAt, username: account.username }
}

/**
 * held: the platform has it. unclear: it might. none: it certainly does not, and
 * the post is an ordinary scheduled one again.
 */
const setHandover = async (userId, postId, state) => {
  const changes = {
    held: { handover: 'held' },
    // Without a time it is no longer in progress, so the user can be asked at once
    unclear: { handover: 'unclear', handoverAt: null },
    none: { handover: null, handoverAt: null },
  }
  if (!Object.hasOwn(changes, state)) throw fail('Invalid state', 400)
  const post = await Post.findOneAndUpdate(
    { _id: postId, user: userId, status: 'scheduled', handover: { $ne: null } },
    { $set: changes[state] },
    { new: true }
  )
  if (!post) throw fail('This post has changed in the meantime. Reload the page to see how it stands.', 409)
  logger.info('Handover updated', { postId, platform: post.platform, state })
  return post
}

/** What the user still has to do: posts to hand over, and posts to look up. */
const listHandovers = async (userId, now = Date.now()) => {
  const accounts = await PlatformAccount.distinct('_id', {
    user: userId, isActive: true, externalAccountId: null, platform: { $in: Object.keys(SCHEDULERS) },
  })
  const [waiting, unclear] = await Promise.all([
    Post.find({ user: userId, status: 'scheduled', handover: null, publishKey: null, platformAccountId: { $in: accounts } })
      .sort({ scheduledAt: 1 }).lean(),
    Post.find({
      user: userId, status: 'scheduled', handover: 'unclear',
      $or: [{ handoverAt: null }, { handoverAt: { $lt: new Date(now - IN_PROGRESS_MS) } }],
    }).sort({ scheduledAt: 1 }).lean(),
  ])
  return { waiting: waiting.filter((post) => !whyNot(post, now)), unclear }
}

// ─── When the time has come ───────────────────────────────────────────────────

/** Every minute. The platform has sent these, or only the user can find out. */
const settleHandovers = async (now = Date.now()) => {
  const due = { status: 'scheduled', scheduledAt: { $lte: new Date(now) } }
  await Post.updateMany({ ...due, handover: 'held' }, [
    { $set: { status: 'published', publishedAt: '$scheduledAt', automationError: null } },
  ])
  for (const platform of Object.keys(SCHEDULERS)) {
    await Post.updateMany({ ...due, handover: 'unclear', platform }, [
      { $set: { status: 'failed', submittedAt: '$scheduledAt', automationError: maybeLive(platform) } },
    ])
  }
}

module.exports = { startHandover, setHandover, listHandovers, settleHandovers, whyNot }
