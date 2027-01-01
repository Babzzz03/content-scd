const router = require('express').Router()
const rateLimit = require('express-rate-limit')
const ctrl = require('../controllers/admin.controller')
const { authenticate, requireSuperAdmin } = require('../middleware/auth.middleware')
const { handleValidation } = require('../middleware/validate.middleware')
const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const { rules } = ctrl
const on = (rule, handler) => [...rule, handleValidation, w(handler)]

// For the whole file, so a new route cannot be forgotten
router.use(authenticate, requireSuperAdmin)
// A stolen session should not be able to empty everything in a minute
const changes = rateLimit({
  windowMs: 15 * 60_000, max: 200, skip: (req) => req.method === 'GET',
  keyGenerator: (req) => `admin:${req.user._id}`,
  message: { success: false, error: 'That is a lot of changes at once. Wait a few minutes.' },
})
router.use(changes)

router.get('/overview', w(ctrl.overview))
router.get('/problems', w(ctrl.problems))
router.get('/history', ...on(rules.history, ctrl.history))

router.get('/customers', ...on(rules.list, ctrl.listCustomers))
router.get('/customers/:id', ...on(rules.id, ctrl.getCustomer))
router.post('/customers/:id/plan', ...on(rules.plan, ctrl.changePlan))
router.post('/customers/:id/cancel-subscription', ...on(rules.id, ctrl.cancelSubscription))
router.post('/customers/:id/reset-usage', ...on(rules.id, ctrl.resetUsage))
router.post('/customers/:id/password-link', ...on(rules.id, ctrl.sendPasswordReset))
router.post('/customers/:id/suspend', ...on(rules.suspend, ctrl.suspend))
router.post('/customers/:id/reactivate', ...on(rules.id, ctrl.reactivate))
router.post('/customers/:id/key', ...on(rules.giveKey, ctrl.giveKey))
router.delete('/customers/:id/key', ...on(rules.takeKey, ctrl.takeKey))

router.get('/keys', w(ctrl.listKeys))
router.post('/keys', ...on(rules.addKeys, ctrl.addKeys))
router.post('/keys/check', w(ctrl.checkKeys))
router.patch('/keys/:id', ...on(rules.updateKey, ctrl.updateKey))
router.post('/keys/:id/replace', ...on(rules.replaceKey, ctrl.replaceKey))
router.delete('/keys/:id', ...on(rules.id, ctrl.removeKey))

module.exports = router
