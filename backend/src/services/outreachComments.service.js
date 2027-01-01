/**
 * The limits on commenting under other people's posts. The browser does the
 * commenting, and has to ask here before each one.
 */
const OutreachComment = require('../models/OutreachComment')
const BrandVoice = require('../models/BrandVoice')
const PlatformAccount = require('../models/PlatformAccount')
const Post = require('../models/Post')
const { generateContextualReply, generateNicheTrendingHashtags } = require('./deepseek.service')
const logger = require('../utils/logger')

/** Comments a day for one account. People comment more, but not on strangers all day. */
const DAILY_LIMIT = 15
const DAY_MS = 24 * 60 * 60_000

const POST_ADDRESS = { instagram: /\/(?:p|reel|reels)\/([\w-]+)/, x: /\/status\/(\d+)/ }

/** The part of an address that names the post, whatever else is around it. */
const postKeyOf = (url, platform = 'instagram') => String(url).match(POST_ADDRESS[platform])?.[1] || null

const leftToday = async (accountId) =>
  Math.max(0, DAILY_LIMIT - await OutreachComment.countDocuments({ platformAccount: accountId, createdAt: { $gt: new Date(Date.now() - DAY_MS) } }))

/** What one run may use: claim before writing, then confirm or release. */
const guardFor = (account) => ({
  /** False when this post was commented on before, is our own, or today's limit is used up. */
  claim: async (url, postKey = postKeyOf(url, account.platform)) => {
    if (!postKey || !(await leftToday(account._id))) return false
    if (await Post.exists({ user: account.user, postUrl: { $regex: `/${postKey.replace(/[^\w-]/g, '')}(/|$)` } })) return false
    try {
      await OutreachComment.create({ user: account.user, platformAccount: account._id, platform: account.platform, postKey, postUrl: url })
      return true
    } catch (err) {
      if (err.code === 11000) return false
      throw err
    }
  },
  confirm: (url, text, isConfirmed, postKey = postKeyOf(url, account.platform)) => OutreachComment.updateOne(
    { user: account.user, platform: account.platform, postKey }, { text, isConfirmed }
  ),
  /** Only when nothing was sent, so the post may be tried another day. */
  release: (url, postKey = postKeyOf(url, account.platform)) => OutreachComment.deleteOne({ user: account.user, platform: account.platform, postKey }),
})

// ─── Helped comments ──────────────────────────────────────────────────────────
//
// PostFlow finds the posts and writes the words. The customer pastes them, so
// nothing on X or Instagram is ever done by a program.

const HELPED_PLATFORMS = ['x', 'instagram']
const MAX_SHOWN = 8
const MAX_AGE_MS = 7 * DAY_MS

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })

const accountFor = async (user, platform) => {
  if (!HELPED_PLATFORMS.includes(platform)) throw fail('This works for X and Instagram.')
  const account = await PlatformAccount.findOne({ user: user._id, platform, isActive: true })
  if (!account) throw fail(`Connect your ${platform === 'x' ? 'X' : 'Instagram'} account in Settings first.`)
  return account
}

/** What the extension should look for. */
const planSearch = async (user, { platform, topic }) => {
  const account = await accountFor(user, platform)
  const left = await leftToday(account._id)
  if (!left) throw fail(`You have reached today's limit of ${DAILY_LIMIT} comments. It protects your account.`)
  const subject = String(topic || '').trim().slice(0, 80)
  if (!subject) throw fail('Say what the posts should be about.')
  // Answers in the middle of somebody else's argument are no place for a business
  if (platform === 'x') return { searches: [`${subject} -filter:replies`], left }
  const tags = await generateNicheTrendingHashtags({ niche: subject, platform, count: 3 }).catch((err) => {
    logger.warn('No hashtags from AI, using the topic itself', { err: err.message })
    return []
  })
  const own = subject.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  return { searches: [...new Set([...tags.map((t) => t.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '')), own])].filter(Boolean).slice(0, 3), left }
}

/** From what was seen, only posts worth a comment: fresh, with words, not ours and not done before. */
const choosePosts = async (user, { platform, posts }, now = Date.now()) => {
  const account = await accountFor(user, platform)
  if (!Array.isArray(posts)) throw fail('No posts to choose from')
  const byKey = new Map()
  for (const post of posts.slice(0, 100)) {
    const key = postKeyOf(post?.url, platform)
    const text = String(post?.text ?? '').trim().slice(0, 2000)
    const author = String(post?.author ?? '').replace(/[^\w.]/g, '')
    const at = post?.postedAt ? new Date(post.postedAt) : null
    if (!key || !author || text.replace(/[#@]\S+/g, '').trim().length < 20) continue
    if (author.toLowerCase() === account.username.toLowerCase()) continue
    // An unknown date is not an old one
    if (at && !(now - at < MAX_AGE_MS)) continue
    const url = platform === 'x' ? `https://x.com/${author}/status/${key}` : `https://www.instagram.com/p/${key}/`
    byKey.set(key, { url, author, text, postedAt: at, likes: Math.max(0, Number(post.likes) || 0) })
  }
  const done = new Set(await OutreachComment.distinct('postKey', { user: user._id, platform, postKey: { $in: [...byKey.keys()] } }))
  const seenAuthors = new Set()
  return [...byKey].filter(([key]) => !done.has(key)).map(([, post]) => post)
    // Seen by some people, but not so many that one more comment disappears
    .sort((a, b) => Math.min(b.likes, 300) - Math.min(a.likes, 300))
    // Several comments to one person at once looks like a machine
    .filter(({ author }) => !seenAuthors.has(author) && seenAuthors.add(author))
    .slice(0, MAX_SHOWN)
}

/** Empty when a post is better left alone, such as bad news or advertising. */
const writeComment = async (user, { platform, text, tone }, alsoWritten = []) => {
  const account = await accountFor(user, platform)
  const [brandVoice, recent] = await Promise.all([
    BrandVoice.findOne({ user: user._id }).lean(),
    OutreachComment.find({ platformAccount: account._id, text: { $gt: '' } }).sort({ createdAt: -1 }).limit(5).lean(),
  ])
  return generateContextualReply({
    tweetText: String(text || '').slice(0, 2000), platform, brandVoice, isReviewed: true,
    tone: typeof tone === 'string' ? tone.slice(0, 30) : undefined,
    // The writer looks at the last five
    previous: [...alsoWritten, ...recent.map((c) => c.text)].slice(0, 5),
  })
}

/** Counted when the customer copies it, because we cannot see what happens on the platform. */
const claimComment = async (user, { platform, url, text }) => {
  const account = await accountFor(user, platform)
  const guard = guardFor(account)
  if (!(await guard.claim(String(url)))) {
    throw fail(await leftToday(account._id) ? 'You already commented on this post.' : `You have reached today's limit of ${DAILY_LIMIT} comments. It protects your account.`, 409)
  }
  await guard.confirm(url, String(text || '').slice(0, 2000), false)
  return { left: await leftToday(account._id) }
}

const releaseComment = async (user, { platform, url }) => {
  const account = await accountFor(user, platform)
  await guardFor(account).release(String(url))
  return { left: await leftToday(account._id) }
}

module.exports = { DAILY_LIMIT, postKeyOf, leftToday, guardFor, planSearch, choosePosts, writeComment, claimComment, releaseComment }
