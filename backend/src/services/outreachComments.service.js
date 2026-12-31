/**
 * The limits on commenting under other people's posts. The browser does the
 * commenting, and has to ask here before each one.
 */
const OutreachComment = require('../models/OutreachComment')
const Post = require('../models/Post')

/**
 * Comments a day for one account. People comment more, but not on strangers all
 * day. A platform missing here cannot be commented on at all.
 */
const DAILY_LIMITS = { x: 10, instagram: 15 }
const DAY_MS = 24 * 60 * 60_000

/** The part of a post's address that names it, whatever else is around it. */
const postKeyOf = (url) => String(url).match(/\/status\/(\d+)|\/(?:p|reel|reels)\/([^/?#]+)/)?.slice(1).find(Boolean) || null

const POST_HOSTS = { x: /^(www\.|mobile\.)?(x|twitter)\.com$/, instagram: /^(www\.)?instagram\.com$/ }

/** A clean address for a post the user pasted, or null when it is not one on this platform. */
const cleanPostUrl = (platform, value) => {
  const text = String(value).trim()
  if (!URL.canParse(text)) return null
  const { protocol, hostname, pathname } = new URL(text)
  const key = postKeyOf(pathname)
  if (!key || !/^https?:$/.test(protocol) || !POST_HOSTS[platform]?.test(hostname)) return null
  if (platform === 'x') return /^\d+$/.test(key) ? `https://x.com/i/status/${key}` : null
  return `https://www.instagram.com/p/${key}/`
}

const leftToday = async ({ _id, platform }) =>
  Math.max(0, (DAILY_LIMITS[platform] || 0) - await OutreachComment.countDocuments({ platformAccount: _id, createdAt: { $gt: new Date(Date.now() - DAY_MS) } }))

const wasAnswered = async ({ user, platform }, url) => Boolean(await OutreachComment.exists({ user, platform, postKey: postKeyOf(url) }))

/** What one run may use: claim before writing, then confirm or release. */
const guardFor = (account) => {
  const { user, platform } = account
  const rowFor = (url) => ({ user, platform, postKey: postKeyOf(url) })
  return {
    left: () => leftToday(account),
    wasAnswered: (url) => wasAnswered(account, url),
    /** False when this post was commented on before, is our own, or today's limit is used up. */
    claim: async (url, text) => {
      const postKey = postKeyOf(url)
      if (!postKey || !(await leftToday(account))) return false
      if (await Post.exists({ user, postUrl: { $regex: `/${postKey.replace(/[^\w-]/g, '')}(/|$)` } })) return false
      try {
        // The words are kept from the start, so the log has them even after a crash
        await OutreachComment.create({ ...rowFor(url), platformAccount: account._id, postUrl: url, text })
        return true
      } catch (err) {
        if (err.code === 11000) return false
        throw err
      }
    },
    confirm: (url, { isConfirmed, replyUrl = null }) => OutreachComment.updateOne(rowFor(url), { isConfirmed, replyUrl }),
    /** Only when nothing was sent, so the post may be tried another day. */
    release: (url) => OutreachComment.deleteOne(rowFor(url)),
  }
}

module.exports = { DAILY_LIMITS, postKeyOf, cleanPostUrl, leftToday, wasAnswered, guardFor }
