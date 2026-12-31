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

/**
 * X is only ever used from the customer's own browser. The robot on our server
 * looked for a post window that X replaced at the end of 2026, and it needed
 * their session.
 */
const OWN_BROWSER_ONLY = ['x']
const isOwnBrowserOnly = (platform) => OWN_BROWSER_ONLY.includes(platform)
const MAX_THREAD = 25

/** Longer than the extension ever works on one post */
const IN_PROGRESS_MS = 5 * MINUTE
/** An edit that has just started wins from a handover */
const EDIT_MS = MINUTE

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

const isVideo = (url) => /\/video\/|\.(mp4|mov|webm)(\?|$)/i.test(url)

const isThread = (post) => post.postType === 'thread' && post.threadParts?.length > 1

const tooSoonMessage = (platform) =>
  `Choose a time at least ${SCHEDULERS[platform].minLead / MINUTE} minutes from now, or press Publish now. ${PLATFORM_LABELS[platform]} needs a moment to take it over.`

/** Nobody else will send these, so a time that cannot work is refused at once. */
const isTooSoon = (platform, scheduledAt, now = Date.now()) =>
  isOwnBrowserOnly(platform) && Boolean(scheduledAt) && new Date(scheduledAt) - now < SCHEDULERS[platform].minLead

/** Why the platform's scheduler cannot take this post, or null when it can. */
const whyNot = (post, now = Date.now()) => {
  const limits = SCHEDULERS[post.platform]
  const label = PLATFORM_LABELS[post.platform]
  if (!limits) return `${label} has no scheduler that PostFlow can use.`
  if (isThread(post) && post.platform !== 'x') return `${label} has no threads.`
  if (post.platform === 'linkedin' && post.mediaUrls.some(isVideo)) return 'PostFlow sends LinkedIn videos itself.'
  const lead = post.scheduledAt - now
  if (lead < limits.minLead) return tooSoonMessage(post.platform)
  if (lead > limits.maxLead) return `This is further ahead than ${label} accepts. Try again closer to the date.`
  return null
}

// ─── Handing over ─────────────────────────────────────────────────────────────

/**
 * What goes in each box. With a picture for every part, each gets its own.
 * Otherwise they all belong to the first.
 */
const partsOf = (post) => {
  if (!isThread(post)) return [{ text: textOf(post), mediaUrls: post.mediaUrls }]
  const texts = post.threadParts.slice(0, MAX_THREAD)
  const hasOneEach = post.mediaUrls.length >= texts.length
  return texts.map((text, i) => ({ text, mediaUrls: hasOneEach ? [post.mediaUrls[i]] : i ? [] : post.mediaUrls }))
}

const jobFor = (post, account, at) => {
  const parts = partsOf(post)
  return {
    parts, at, username: account.username,
    // An extension from before threads only knows these two. For a thread they are
    // missing, so it refuses, instead of sending the first part alone
    ...(parts.length === 1 && at && parts[0]),
  }
}

/** Posting at once. "publishing" keeps everything else away from it meanwhile. */
const startPublishing = async (post, account, now) => {
  if (!isOwnBrowserOnly(post.platform)) throw fail('PostFlow publishes this one itself.', 409)
  const claimed = await Post.findOneAndUpdate(
    { _id: post._id, status: { $in: ['draft', 'scheduled', 'failed'] }, handover: null, publishKey: null, updatedAt: post.updatedAt },
    { $set: { status: 'publishing', handover: 'unclear', handoverAt: new Date(now), automationError: null, submittedAt: null } },
    { new: true }
  )
  if (!claimed) throw fail('This post is already being handled. Reload the page to see how it stands.', 409)
  return jobFor(claimed, account, null)
}

/** Gives out what to schedule, once. The answer is reported to setHandover. */
const startHandover = async (userId, postId, { isNow = false, now = Date.now() } = {}) => {
  const post = await Post.findOne({ _id: postId, user: userId })
  if (!post) throw fail('Post not found', 404)
  const account = await PlatformAccount.findOne({
    _id: post.platformAccountId, user: userId, platform: post.platform, isActive: true, externalAccountId: null,
  })
  if (!account) throw fail('This post does not need to be handed over.', 409)
  if (isNow) return startPublishing(post, account, now)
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
  return jobFor(claimed, account, claimed.scheduledAt)
}

/**
 * held: the platform has it. unclear: it might. none: it certainly does not, and
 * the post is an ordinary scheduled one again. posted: it went out at once.
 */
const setHandover = async (userId, postId, { state, url, problem }) => {
  if (!['held', 'unclear', 'none', 'posted'].includes(state)) throw fail('Invalid state', 400)
  const mine = { _id: postId, user: userId, handover: { $ne: null } }
  const publishing = await Post.findOne({ ...mine, status: 'publishing' })
  if (publishing) return endPublishing(publishing, { state, url, problem })
  const changes = {
    held: { handover: 'held' },
    // Without a time it is no longer in progress, so the user can be asked at once
    unclear: { handover: 'unclear', handoverAt: null },
    none: { handover: null, handoverAt: null },
  }
  if (!changes[state]) throw fail('Invalid state', 400)
  const post = await Post.findOneAndUpdate(
    { ...mine, status: 'scheduled' },
    { $set: changes[state] },
    { new: true }
  )
  if (!post) throw fail('This post has changed in the meantime. Reload the page to see how it stands.', 409)
  logger.info('Handover updated', { postId, platform: post.platform, state })
  return post
}

const endPublishing = async (post, { state, url, problem }) => {
  const statusId = state === 'posted' ? String(url ?? '').match(/^https:\/\/x\.com\/\w{1,15}\/status\/(\d+)$/)?.[1] : null
  const changes = {
    posted: { status: 'published', publishedAt: new Date(), postUrl: statusId ? url : null, platformPostId: statusId ?? null },
    unclear: { status: 'failed', submittedAt: new Date(), automationError: maybeLive(post.platform) },
    none: { status: 'failed', automationError: String(problem || 'The post did not go out.').slice(0, 300) },
  }[state]
  if (!changes) throw fail('Invalid state', 400)
  const ended = await Post.findOneAndUpdate(
    { _id: post._id, status: 'publishing', handover: { $ne: null } },
    { $set: { ...changes, handover: null, handoverAt: null } },
    { new: true }
  )
  if (!ended) throw fail('This post has changed in the meantime. Reload the page to see how it stands.', 409)
  logger.info('Published from the customer\'s browser', { postId: post._id, state })
  return ended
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
  for (const platform of OWN_BROWSER_ONLY) {
    // Stopped halfway, for example because the browser was closed
    await Post.updateMany({ platform, status: 'publishing', handover: 'unclear', handoverAt: { $lt: new Date(now - IN_PROGRESS_MS) } }, {
      $set: { status: 'failed', submittedAt: new Date(now), automationError: maybeLive(platform), handover: null, handoverAt: null },
    })
    await Post.updateMany({ ...due, platform, handover: null, publishKey: null }, {
      $set: { status: 'failed', automationError: `${PLATFORM_LABELS[platform]} never got this post. Next time, press Hand over on the Schedule page before its time. To send it now, press Try again in Chrome on your computer.` },
    })
  }
}

module.exports = { isOwnBrowserOnly, isTooSoon, tooSoonMessage, startHandover, setHandover, listHandovers, settleHandovers, whyNot }
