const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/strategy.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { checkAiQuota } = require('../middleware/plan.middleware')

const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
// Each of these is a long piece of writing by the AI
const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 6, message: { success: false, error: 'Too many requests. Please wait a minute.' } })

router.use(authenticate)
router.get('/',           w(ctrl.list))
router.get('/:id',        w(ctrl.getOne))
router.post('/',          writeLimiter, checkAiQuota, w(ctrl.create))
router.post('/:id/plan',  writeLimiter, checkAiQuota, w(ctrl.planWeeks))
router.patch('/:id/done', w(ctrl.setDone))
router.delete('/:id',     w(ctrl.remove))

module.exports = router
