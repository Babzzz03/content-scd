const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/comment.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { checkAiQuota, requireFeature } = require('../middleware/plan.middleware')

const suggestLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'Generation rate limit exceeded' })
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// Whoever can publish can also answer. "automation" is for comments nobody reads first.
router.use(authenticate, requireFeature('scheduling'))

router.get('/',         w(ctrl.listComments))
router.post('/suggest', suggestLimiter, checkAiQuota, w(ctrl.suggestAnswers))
router.post('/answer',  w(ctrl.answerComment))

module.exports = router
