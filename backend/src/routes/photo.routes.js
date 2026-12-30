const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/photo.controller')
const { authenticate } = require('../middleware/auth.middleware')

// Pixabay allows about 100 requests a minute for all our users together
const limiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: { success: false, error: 'Too many photo searches. Please wait a minute.' } })
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

router.use(authenticate, limiter)

router.get('/search', w(ctrl.search))
router.get('/:id',    w(ctrl.download))

module.exports = router
