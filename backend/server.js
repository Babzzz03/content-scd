require('dotenv').config()
const express = require('express')
const helmet = require('helmet')
const cors = require('cors')
const morgan = require('morgan')

const { connect: connectDB, untilReachable } = require('./src/config/database')
const logger = require('./src/utils/logger')
const { ok, error: apiError } = require('./src/utils/apiResponse')
const routes = require('./src/routes')
const { alertOwner, watchForCrashes } = require('./src/services/alert.service')
const { initAgenda, browserJobsEnabled } = require('./src/jobs/agenda')
const { adoptEnvKey } = require('./src/services/socialKeys.service')
const { recoverStuckPosts, recoverStuckCampaigns } = require('./src/jobs/postScheduler.job')

// ─── App ──────────────────────────────────────────────────────────────────────
watchForCrashes()

const app = express()

// Behind a host every visitor seems to come from the host itself, and one person
// typing wrong passwords would lock everybody out. This is how many proxies to look
// past. Too many, and visitors can make up an address of their own
app.set('trust proxy', Number(process.env.TRUSTED_PROXIES ?? (process.env.NODE_ENV === 'production' ? 1 : 0)))

// ─── Security headers ─────────────────────────────────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))

// ─── CORS ─────────────────────────────────────────────────────────────────────
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  'http://localhost:3001',
]
// The extension may reach these addresses only. They take a code of their own, never a login
const EXTENSION_PATHS = ['/api/platforms/link', '/api/leads/robot/step']
const isExtensionCall = (req, origin) =>
  EXTENSION_PATHS.includes(req.path) && Boolean(origin?.startsWith('chrome-extension://'))

app.use(cors((req, done) => {
  const origin = req.get('origin')
  const isAllowed = !origin || allowedOrigins.includes(origin)
  if (!isAllowed && !isExtensionCall(req, origin)) return done(new Error(`CORS blocked: ${origin}`))
  done(null, {
    origin: true,
    credentials: isAllowed,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
}))

// ─── Body parsing ─────────────────────────────────────────────────────────────
// Webhook signatures cover the exact bytes that were sent, and those are gone
// once the body is parsed, so they are kept for webhook routes only.
const keepRawBody = (req, _res, buf) => {
  if (req.originalUrl.includes('/webhook')) req.rawBody = buf
}
app.use(express.json({ limit: '10mb', verify: keepRawBody }))
app.use(express.urlencoded({ extended: true, limit: '10mb' }))

// ─── HTTP logging ─────────────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev', { stream: { write: (msg) => logger.http(msg.trim()) } }))
}

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api', routes)

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => ok(res, { uptime: process.uptime() }, 'OK'))

// ─── 404 ──────────────────────────────────────────────────────────────────────
app.use((req, res) => apiError(res, `Route ${req.method} ${req.path} not found`, 404))

// ─── Global error handler ─────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  const statusCode = err.statusCode || err.status || 500
  // A refusal with a reason is a normal answer, not a fault of ours
  if (statusCode < 500) logger.warn('Refused', { path: req.path, statusCode, message: err.message })
  else {
    logger.error('Unhandled error', { path: req.path, message: err.message, stack: err.stack })
    // One with a status was foreseen, and has told whoever needs to know
    if (!err.statusCode && !err.message.startsWith('CORS blocked')) alertOwner(`Error on ${req.method} ${req.baseUrl}${req.route?.path ?? req.path.replace(/[a-f0-9]{24}/g, ':id')}`, err)
  }
  apiError(res, err.message || 'Internal server error', statusCode)
})

// ─── Bootstrap ────────────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || '5000', 10)

;(async () => {
  try {
    await connectDB()
    // Before any job: posting needs to know which key a customer has
    await untilReachable(adoptEnvKey)
    /**
     * Job processing is optional per instance.
     *
     * Scraping launches real Chromium browsers, which need 400 to 600 MB. A
     * small hosted instance (Railway free is 0.5 GB) can serve the API and
     * receive WhatsApp webhooks comfortably at ~120 MB, but would be OOM
     * killed the moment a browser starts.
     *
     * Two flags, because "jobs" is not all or nothing:
     *   ENABLE_JOBS=false          HTTP only, no Agenda at all
     *   ENABLE_BROWSER_JOBS=false  run light jobs (WhatsApp sending, follow-up
     *                              drafting) but never launch Chromium
     *
     * A hosted instance uses the second, so WhatsApp keeps working while the
     * laptop is closed and only scraping waits for a machine with RAM. Both
     * share one MongoDB, and Agenda's locking stops a job running twice.
     */
    if (process.env.ENABLE_JOBS === 'false') {
      logger.info('Job processing disabled (ENABLE_JOBS=false). Serving HTTP only.')
    } else {
      // Only the instance that runs browser jobs may reset interrupted ones.
      // Any other instance would be resetting work that is still in progress
      // elsewhere, and a reset post gets published a second time.
      if (browserJobsEnabled()) {
        // Nothing runs yet, so doing this again after a dropped connection is safe
        await untilReachable(recoverStuckPosts)
        await untilReachable(recoverStuckCampaigns)
      }
      await initAgenda()
    }
    app.listen(PORT, () => {
      logger.info(`PostFlow API running on port ${PORT} [${process.env.NODE_ENV}]`)
    })
  } catch (err) {
    logger.error('Failed to start server', { err: err.message })
    await alertOwner('The server could not start', err)
    process.exit(1)
  }
})()

module.exports = app
