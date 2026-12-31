const BrandVoice = require('../models/BrandVoice')
const deepseek = require('../services/deepseek.service')
const outreach = require('../services/outreachComments.service')
const social = require('../services/social.service')
const { readWebsite } = require('../services/brandWebsite.service')
const { ok, badRequest, error: apiError } = require('../utils/apiResponse')
const { isValidPlatform } = require('../utils/helpers')
const logger = require('../utils/logger')

const MAX_ANSWER = 1000

// ─── The business's website, for what the profile leaves out ──────────────────

const SITE_CACHE_MS = 60 * 60_000
const SITE_CACHE_SIZE = 100
const sites = new Map()

/** Empty when the site cannot be read. The answer then says it will check. */
const siteReader = (url) => url && (async () => {
  const known = sites.get(url)
  if (known && Date.now() - known.at < SITE_CACHE_MS) return known.text
  try {
    const { siteText } = await readWebsite(url)
    if (sites.size >= SITE_CACHE_SIZE) sites.delete(sites.keys().next().value)
    sites.set(url, { text: siteText, at: Date.now() })
    return siteText
  } catch (err) {
    logger.warn('Website could not be read for an answer', { code: err.code, err: err.message })
    return ''
  }
})

// ─── Handlers ─────────────────────────────────────────────────────────────────

const connectionProblem = (req, res, err, message) => {
  if (err.statusCode) return apiError(res, err.message, err.statusCode)
  logger.error('Comments problem', { userId: req.user._id, code: err.code, status: err.httpStatus, err: err.message })
  // Not 503: the site shows that as "PostFlow is down", and only this card is affected
  return apiError(res, message, 502)
}

const listComments = async (req, res) => {
  const { platform } = req.query
  if (!isValidPlatform(platform)) return badRequest(res, 'Invalid platform')
  try {
    ok(res, { comments: await social.waitingComments(req.user, platform) })
  } catch (err) {
    connectionProblem(req, res, err, 'We could not load your comments. Please try again in a moment.')
  }
}

const suggestAnswers = async (req, res) => {
  const { postId, commentId } = req.body
  if (!postId || !commentId) return badRequest(res, 'Choose a comment first')
  let found
  try {
    found = await social.findComment(req.user, postId, String(commentId))
  } catch (err) {
    return connectionProblem(req, res, err, 'We could not load that comment. Please try again in a moment.')
  }
  const { post, comment } = found
  const brandVoice = await BrandVoice.findOne({ user: req.user._id })
  const { kind, known, answers } = await deepseek.generateCommentAnswers({
    postText: post.content,
    comment: comment.text,
    thread: comment.replies.map((r) => r.text),
    platform: post.platform,
    brandVoice,
    readSite: siteReader(brandVoice?.websiteUrl),
  })
  ok(res, { kind, known, answers })
}

const answerComment = async (req, res) => {
  const { postId, commentId } = req.body
  const text = String(req.body.text || '').trim()
  if (!postId || !commentId) return badRequest(res, 'Choose a comment first')
  if (!text) return badRequest(res, 'Write your answer first')
  if (text.length > MAX_ANSWER) return badRequest(res, `Keep your answer under ${MAX_ANSWER} characters`)
  try {
    await social.answerComment(req.user, { postId, commentId: String(commentId), text })
    ok(res, {}, 'Answer posted')
  } catch (err) {
    connectionProblem(req, res, err, err.refused
      ? 'Your answer was not accepted. The comment may have been removed.'
      : 'We could not confirm your answer was posted. Check the post before you send it again.')
  }
}

// ─── Under other people's posts, pasted by the customer ───────────────────────

const planSearch = async (req, res) => ok(res, await outreach.planSearch(req.user, req.body))
const choosePosts = async (req, res) => ok(res, { posts: await outreach.choosePosts(req.user, req.body) })
const writeComment = async (req, res) => ok(res, { comment: await outreach.writeComment(req.user, req.body) })
const claimComment = async (req, res) => ok(res, await outreach.claimComment(req.user, req.body))
const releaseComment = async (req, res) => ok(res, await outreach.releaseComment(req.user, req.body))

module.exports = {
  listComments, suggestAnswers, answerComment,
  planSearch, choosePosts, writeComment, claimComment, releaseComment,
}
