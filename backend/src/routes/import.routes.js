const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/import.controller')
const { authenticate } = require('../middleware/auth.middleware')

// X sees one address for all our users, so one of them must not use it all up
const limit = (max) => rateLimit({
  windowMs: 60 * 1000,
  max,
  keyGenerator: (req) => String(req.user._id),
  message: { success: false, error: 'That is a lot of imports in one minute. Please wait a moment.' },
})
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

router.use(authenticate)

router.post('/x',      limit(10), w(ctrl.fromX))
// One post can hold four videos
router.get('/x/video', limit(40), w(ctrl.xVideo))

module.exports = router
