const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/commentDm.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { checkAiQuota, requireFeature } = require('../middleware/plan.middleware')

const suggestLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: { success: false, error: 'Too many requests. Please wait a minute.' } })
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

router.use(authenticate)

// Also on the free plan, where it says what is needed
router.get('/',            w(ctrl.list))

router.use(requireFeature('scheduling'))
router.post('/',           w(ctrl.create))
router.post('/suggest',    suggestLimiter, checkAiQuota, w(ctrl.suggest))
router.patch('/:id',       w(ctrl.update))
router.post('/:id/switch', w(ctrl.setOn))
router.get('/:id/runs',    w(ctrl.runs))
router.delete('/:id',      w(ctrl.remove))

module.exports = router
