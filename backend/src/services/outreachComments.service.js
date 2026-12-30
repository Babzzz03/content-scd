/**
 * The limits on commenting under other people's posts. The browser does the
 * commenting, and has to ask here before each one.
 */
const OutreachComment = require('../models/OutreachComment')
const Post = require('../models/Post')

/** Comments a day for one account. People comment more, but not on strangers all day. */
const DAILY_LIMIT = 15
const DAY_MS = 24 * 60 * 60_000

/** The part of an Instagram address that names the post, whatever else is around it. */
const postKeyOf = (url) => String(url).match(/\/(?:p|reel|reels)\/([^/?#]+)/)?.[1] || null

const leftToday = async (accountId) =>
  Math.max(0, DAILY_LIMIT - await OutreachComment.countDocuments({ platformAccount: accountId, createdAt: { $gt: new Date(Date.now() - DAY_MS) } }))

/** What one run may use: claim before writing, then confirm or release. */
const guardFor = (account) => ({
  /** False when this post was commented on before, is our own, or today's limit is used up. */
  claim: async (url) => {
    const postKey = postKeyOf(url)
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
  confirm: (url, text, isConfirmed) => OutreachComment.updateOne(
    { user: account.user, platform: account.platform, postKey: postKeyOf(url) }, { text, isConfirmed }
  ),
  /** Only when nothing was sent, so the post may be tried another day. */
  release: (url) => OutreachComment.deleteOne({ user: account.user, platform: account.platform, postKey: postKeyOf(url) }),
})

module.exports = { DAILY_LIMIT, postKeyOf, leftToday, guardFor }
