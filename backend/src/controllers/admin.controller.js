const { body, param, query } = require('express-validator')
const admin = require('../services/admin.service')
const keys = require('../services/socialKeys.service')
const { PLANS } = require('../config/constants')
const { ok, error: apiError } = require('../utils/apiResponse')

// ─── What may come in ─────────────────────────────────────────────────────────

const id = param('id').isMongoId().withMessage('Not found')
const page = query('page').optional().isInt({ min: 1, max: 10_000 }).toInt()
const capacity = (field) => field.isInt({ min: keys.PLACES_EACH, max: 100_000 }).toInt().withMessage(`At least ${keys.PLACES_EACH} places`)

const rules = {
  id: [id],
  list: [
    query('search').optional().isString().trim().isLength({ max: 100 }),
    query('plan').optional().isIn(Object.keys(PLANS)),
    query('status').optional().isIn(['paying', 'suspended', 'waiting']),
    page,
  ],
  history: [page],
  plan: [
    id,
    body('plan').isIn(Object.keys(PLANS)).withMessage('Choose a plan'),
    body('endsAt').optional({ values: 'null' }).isISO8601().toDate().custom((date) => date > new Date()).withMessage('The end date must be in the future'),
  ],
  suspend: [id, body('reason').optional().isString().trim().isLength({ max: 300 })],
  addKeys: [body('text').isString().isLength({ min: 1, max: 20_000 }).withMessage('Paste at least one key'), capacity(body('capacity').default(keys.PLACES_EACH))],
  updateKey: [
    id,
    body('label').optional().isString().trim().isLength({ min: 1, max: 60 }).withMessage('Give it a name'),
    capacity(body('capacity').optional()),
    body('isPaused').optional().isBoolean({ strict: true }),
  ],
  replaceKey: [id, body('key').isString().trim().isLength({ min: 8, max: 500 }).withMessage('Paste the new key')],
  giveKey: [id, body('keyId').optional({ values: 'null' }).isMongoId()],
  takeKey: [id, body('isForced').optional().isBoolean({ strict: true })],
}

// ─── Handlers ─────────────────────────────────────────────────────────────────

/** One that carries extra details, such as "you may force this". */
const withDetails = (handler) => async (req, res) => {
  try {
    await handler(req, res)
  } catch (err) {
    if (!err.statusCode || !err.details) throw err
    apiError(res, err.message, err.statusCode, err.details)
  }
}

const overview = async (_req, res) => ok(res, await admin.overview())
const listCustomers = async (req, res) => ok(res, await admin.listCustomers(req.query))
const getCustomer = async (req, res) => ok(res, await admin.getCustomer(req.params.id))

const changePlan = async (req, res) => {
  await admin.changePlan(req.user, req.params.id, { plan: req.body.plan, endsAt: req.body.endsAt ?? null })
  ok(res, {}, `Plan changed to ${PLANS[req.body.plan].label}`)
}
const cancelSubscription = async (req, res) => {
  await admin.cancelSubscription(req.user, req.params.id)
  ok(res, {}, 'Subscription cancelled. The plan stays until the paid month is over.')
}
const resetUsage = async (req, res) => {
  await admin.resetUsage(req.user, req.params.id)
  ok(res, {}, 'This month starts again at zero')
}
const sendPasswordReset = async (req, res) => {
  await admin.sendPasswordReset(req.user, req.params.id)
  ok(res, {}, 'A link to choose a new password is on its way')
}
const suspend = async (req, res) => {
  const { unstopped, isQuiet } = await admin.suspend(req.user, req.params.id, req.body.reason)
  const running = [
    unstopped && `${unstopped} post(s) were already on their way or in the platform's own scheduler, so they may still appear.`,
    !isQuiet && 'Zernio did not answer, so their comment to DM may still run. PostFlow tries again every hour.',
  ].filter(Boolean)
  ok(res, { unstopped }, ['Suspended.', ...(running.length ? running : ['They are signed out and nothing goes out for them.'])].join(' '))
}
const reactivate = async (req, res) => {
  const { missed } = await admin.reactivate(req.user, req.params.id)
  ok(res, { missed }, missed ? `Active again. ${missed} post(s) missed their time, the customer chooses a new one.` : 'Active again')
}

const listKeys = async (_req, res) => ok(res, await admin.listKeys())
const addKeys = async (req, res) => {
  const results = await admin.addKeys(req.user, { text: req.body.text, capacity: req.body.capacity })
  ok(res, { results })
}
const checkKeys = async (_req, res) => {
  await keys.checkAll()
  ok(res, await admin.listKeys(), 'Keys checked')
}
const updateKey = async (req, res) => {
  const { label, capacity: places, isPaused } = req.body
  await admin.updateKey(req.user, req.params.id, { label, capacity: places, isPaused })
  ok(res, {}, 'Key saved')
}
const replaceKey = async (req, res) => {
  await admin.replaceKey(req.user, req.params.id, req.body.key)
  ok(res, {}, 'Key replaced')
}
const removeKey = async (req, res) => {
  await admin.removeKey(req.user, req.params.id)
  ok(res, {}, 'Key removed')
}
const giveKey = async (req, res) => {
  await admin.giveKey(req.user, req.params.id, req.body.keyId ?? null)
  ok(res, {}, 'Key given')
}
const takeKey = async (req, res) => {
  const { unsure } = await admin.takeKey(req.user, req.params.id, { isForced: req.body.isForced === true })
  ok(res, { unsure }, unsure ? `Key taken back. ${unsure} post(s) may still go out.` : 'Key taken back. They can connect again when they get a new one.')
}

const problems = async (_req, res) => ok(res, await admin.problems())
const history = async (req, res) => ok(res, await admin.history(req.query))

module.exports = {
  rules, overview, listCustomers, getCustomer, changePlan, cancelSubscription, resetUsage, sendPasswordReset, suspend, reactivate,
  listKeys, addKeys, checkKeys, updateKey, replaceKey, removeKey, giveKey, takeKey: withDetails(takeKey), problems, history,
}
