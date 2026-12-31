const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/comment.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { checkAiQuota, requireFeature } = require('../middleware/plan.middleware')

const suggestLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: { success: false, error: 'Too many requests. Please wait a minute.' } })
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// Whoever can publish can also answer. "automation" is for comments nobody reads first.
router.use(authenticate, requireFeature('scheduling'))

router.get('/',         w(ctrl.listComments))
router.post('/suggest', suggestLimiter, checkAiQuota, w(ctrl.suggestAnswers))
router.post('/answer',  w(ctrl.answerComment))

router.post('/outreach/search',  suggestLimiter, checkAiQuota, w(ctrl.planSearch))
router.post('/outreach/choose',  w(ctrl.choosePosts))
router.post('/outreach/write',   suggestLimiter, checkAiQuota, w(ctrl.writeComment))
router.post('/outreach/claim',   w(ctrl.claimComment))
router.post('/outreach/release', w(ctrl.releaseComment))

module.exports = router
