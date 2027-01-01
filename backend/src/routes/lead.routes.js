const router = require('express').Router()
const ctrl = require('../controllers/lead.controller')
const { authenticate } = require('../middleware/auth.middleware')
const { checkAiQuota, requireFeature } = require('../middleware/plan.middleware')
const rateLimit = require('express-rate-limit')

const w = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// Discovery drives a real browser — throttle them hard so a
// runaway client cannot queue dozens of concurrent automation runs.
const automationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { success: false, error: 'Too many requests. Please wait a minute.' },
})

// The extension, before the login check: it holds a code for one run, not a login.
// A run asks for a step every few seconds at most
const robotLimiter = rateLimit({ windowMs: 60 * 1000, max: 240, message: { success: false, error: 'Too many steps. Please wait a minute.' } })
router.post('/robot/step', robotLimiter, w(ctrl.robotStep))

router.use(authenticate, requireFeature('leads'))

// ── Campaigns ────────────────────────────────────────────────────────────────
router.get('/campaigns',            w(ctrl.listCampaigns))
router.post('/campaigns',           w(ctrl.createCampaign))
router.get('/campaigns/:id',        w(ctrl.getCampaign))
router.patch('/campaigns/:id',      w(ctrl.updateCampaign))
router.delete('/campaigns/:id',     w(ctrl.deleteCampaign))
router.post('/campaigns/:id/discover',     automationLimiter, w(ctrl.startDiscovery))
router.post('/campaigns/:id/pause',        w(ctrl.pauseCampaign))
router.post('/campaigns/:id/resume',       w(ctrl.resumeCampaign))

router.get('/campaigns/:id/robot',            w(ctrl.robotStatus))
router.post('/campaigns/:id/robot',           automationLimiter, w(ctrl.robotStart))
router.post('/campaigns/:id/robot/confirmed', w(ctrl.robotConfirmed))
router.post('/robot/:runId/stop',             w(ctrl.robotStop))

// ── The comment before the message ───────────────────────────────────────────
const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: { success: false, error: 'Too many requests. Please wait a minute.' } })
router.get('/campaigns/:id/comments', w(ctrl.firstComments))
router.post('/:id/comment/write',     writeLimiter, checkAiQuota, w(ctrl.writeFirstComment))
router.post('/:id/comment/done',      w(ctrl.firstCommentDone))
router.post('/:id/comment/skip',      w(ctrl.skipFirstComment))
router.post('/:id/comment/undo',      w(ctrl.undoFirstComment))

// ── Messages, sent by hand ───────────────────────────────────────────────────
router.get('/campaigns/:id/messages', w(ctrl.messagesToday))
router.post('/:id/message/copied',    w(ctrl.messageCopied))
router.post('/:id/message/undo',      w(ctrl.undoMessage))
router.post('/:id/message/answered',  w(ctrl.leadAnswered))

// ── Leads ────────────────────────────────────────────────────────────────────
// Static paths must precede /:id or "stats" and "export" match as ids
router.get('/stats',    w(ctrl.getLeadStats))
router.get('/export',   w(ctrl.exportLeads))
router.post('/bulk',    w(ctrl.bulkAction))

router.get('/',            w(ctrl.listLeads))
router.get('/:id',         w(ctrl.getLead))
router.patch('/:id',       w(ctrl.updateLead))
router.post('/:id/approve', w(ctrl.approveLead))
router.post('/:id/skip',    w(ctrl.skipLead))
router.post('/:id/draft',   automationLimiter, w(ctrl.redraftLead))

// ── Google Maps call list ────────────────────────────────────────────────────
router.post('/:id/script',  automationLimiter, w(ctrl.generateScript))
router.post('/:id/outcome', w(ctrl.recordOutcome))

module.exports = router
