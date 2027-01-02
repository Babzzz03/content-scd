const mongoose = require('mongoose')
const BrandVoice = require('../models/BrandVoice')
const Post = require('../models/Post')
const commentDm = require('../services/commentDm.service')
const deepseek = require('../services/deepseek.service')
const { ok, created, badRequest, error: apiError } = require('../utils/apiResponse')
const logger = require('../utils/logger')

const MAX_OFFER = 500

/** Everything here asks the provider, so a failure there is worded in one place. */
const handle = (work, message) => async (req, res) => {
  try {
    await work(req, res)
  } catch (err) {
    if (err.statusCode) return apiError(res, err.message, err.statusCode)
    logger.error('Comment to DM problem', { userId: req.user._id, code: err.code, status: err.httpStatus, err: err.message, details: err.details })
    // Not 503: the site shows that as "PostFlow is down", and only this card is affected
    return apiError(res, message, 502)
  }
}

const UNSURE = 'We could not confirm this. Look at the list before you try again.'

const list = handle(async (req, res) => ok(res, await commentDm.list(req.user)),
  'We could not load your rules. Please try again in a moment.')

const create = handle(async (req, res) => {
  const { postId } = req.body
  if (postId && !mongoose.isValidObjectId(postId)) return badRequest(res, 'Choose a post from the list')
  created(res, { id: await commentDm.create(req.user, req.body) }, 'Switched on')
}, UNSURE)

const update = handle(async (req, res) => {
  const { postId } = req.body
  if (postId && postId !== 'keep' && !mongoose.isValidObjectId(postId)) return badRequest(res, 'Choose a post from the list')
  await commentDm.update(req.user, req.params.id, req.body)
  ok(res, {}, 'Saved')
}, UNSURE)

const setOn = handle(async (req, res) => {
  if (typeof req.body.isOn !== 'boolean') return badRequest(res, 'Say whether it should be on')
  await commentDm.setOn(req.user, req.params.id, req.body.isOn)
  ok(res, {}, req.body.isOn ? 'Switched on' : 'Switched off')
}, UNSURE)

const remove = handle(async (req, res) => {
  await commentDm.remove(req.user, req.params.id)
  ok(res, {}, 'Deleted')
}, UNSURE)

const runs = handle(async (req, res) => ok(res, { runs: await commentDm.runs(req.user, req.params.id) }),
  'We could not load who got a message. Please try again in a moment.')

const suggest = async (req, res) => {
  const offer = String(req.body.offer || '').trim()
  if (!offer) return badRequest(res, 'Say what people should get first')
  if (offer.length > MAX_OFFER) return badRequest(res, `Keep it under ${MAX_OFFER} characters`)
  const { postId } = req.body
  const [brandVoice, post] = await Promise.all([
    BrandVoice.findOne({ user: req.user._id }),
    mongoose.isValidObjectId(postId) ? Post.findOne({ _id: postId, user: req.user._id }).select('content') : null,
  ])
  try {
    ok(res, await deepseek.generateCommentDm({ offer, postText: post?.content, link: String(req.body.link || '').trim(), brandVoice }))
  } catch (err) {
    logger.warn('No message could be written', { userId: req.user._id, err: err.message })
    return apiError(res, 'The AI could not write this one. Try again, or write it yourself.', 502)
  }
}

module.exports = { list, create, update, setOn, remove, runs, suggest }
