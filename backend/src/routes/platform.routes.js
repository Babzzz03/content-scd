const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/platform.controller')
const { authenticate } = require('../middleware/auth.middleware')
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const linkLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, message: { success: false, error: 'Too many attempts. Please wait a minute.' } })

// Before authenticate: the extension is not logged in, its one-time code is the proof
router.post('/link', linkLimiter, w(ctrl.linkAccount))

router.use(authenticate)
router.get('/',          w(ctrl.listAccounts))
router.post('/',         w(ctrl.connectAccount))
router.post('/connect/:platform', w(ctrl.connectDirect))
router.post('/sync',      w(ctrl.syncAccounts))
router.post('/link-code', w(ctrl.createLinkCode))
router.post('/:id/verify', w(ctrl.verifyCookie))
router.post('/:id/clear-health', w(ctrl.clearAccountHealth))
router.delete('/:id/cookie', w(ctrl.removeCookie))
router.delete('/:id',      w(ctrl.disconnectAccount))

module.exports = router
