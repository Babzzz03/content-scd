const router = require('express').Router()
const ctrl = require('../controllers/auth.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { handleValidation } = require('../middleware/validate.middleware')
const rateLimit = require('express-rate-limit')

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { success: false, error: 'Too many attempts. Please wait 15 minutes, then try again.' } })

// Counted per account as well. Someone guessing from many addresses at once stays
// under the limit above. Only wrong passwords count, and it ends by itself, so a
// stranger cannot lock a customer out for long
const guessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `login:${String(req.body?.email ?? '').trim().toLowerCase()}`,
  message: { success: false, error: 'Too many wrong passwords. Wait 15 minutes, or choose a new password with the link below.' },
})

router.post('/register', authLimiter, ctrl.registerValidation, handleValidation, asyncWrap(ctrl.register))
router.post('/login',    authLimiter, guessLimiter, ctrl.loginValidation, handleValidation, asyncWrap(ctrl.login))
router.post('/refresh',  asyncWrap(ctrl.refresh))
router.post('/forgot',   authLimiter, ctrl.forgotValidation, handleValidation, asyncWrap(ctrl.forgotPassword))
router.post('/reset',    authLimiter, ctrl.resetValidation,  handleValidation, asyncWrap(ctrl.resetPassword))
router.post('/logout',   authenticate, asyncWrap(ctrl.logout))
router.get('/me',        authenticate, asyncWrap(ctrl.me))
router.post('/password', authenticate, authLimiter, ctrl.passwordValidation, handleValidation, asyncWrap(ctrl.changePassword))
router.patch('/profile', authenticate, asyncWrap(ctrl.updateProfile))

function asyncWrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
}

module.exports = router
