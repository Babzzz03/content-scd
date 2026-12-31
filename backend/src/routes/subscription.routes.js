const router = require('express').Router()
const ctrl = require('../controllers/subscription.controller')
const { authenticate } = require('../middleware/auth.middleware')
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// Called by Paystack, not by a signed-in user. server.js keeps req.rawBody for
// the signature check: a raw parser here is too late, the body is already read.
router.post('/webhook', w(ctrl.handleWebhook))

router.use(authenticate)
router.get('/plans',                     w(ctrl.getPlans))
router.get('/current',                   w(ctrl.getCurrentSubscription))
router.post('/cancel',                   w(ctrl.cancelSubscription))
router.post('/checkout',                 w(ctrl.initializeCheckout))
router.get('/verify/:reference',         w(ctrl.verifyPayment))

module.exports = router
