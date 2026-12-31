const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/import.controller')
const { authenticate } = require('../middleware/auth.middleware')

// X sees one address for all our users, so one of them must not use it all up
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: (req) => String(req.user._id),
  message: { success: false, error: 'You have imported 10 posts in a minute. Please wait a moment.' },
})
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

router.use(authenticate, limiter)

router.post('/x', w(ctrl.fromX))

module.exports = router
