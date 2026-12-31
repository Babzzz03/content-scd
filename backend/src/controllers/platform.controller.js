const PlatformAccount = require('../models/PlatformAccount')
const { decryptObject } = require('../services/encryption.service')
const { ok, created, notFound, badRequest, error: apiError } = require('../utils/apiResponse')
const social = require('../services/social.service')
const cookieAccounts = require('../services/cookieAccounts.service')
const AutomationHub = require('../../automation')
const accountHealth = require('../services/accountHealth.service')
const logger = require('../utils/logger')

const PLATFORM_LABELS = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram' }

// ── List connected accounts ───────────────────────────────────────────────────

/** What the browser may know: that a cookie or connection exists, never its value. */
const toPublic = ({ encryptedCredentials, externalAccountId, sessionFile, ...account }) => ({
  ...account,
  hasCookie: Boolean(encryptedCredentials),
  isDirect: Boolean(externalAccountId),
})

const listAccounts = async (req, res) => {
  const accounts = await PlatformAccount.find({ user: req.user._id, isActive: true })
    .select('+encryptedCredentials').lean()
  // The first account of a platform is the one posts go out from
  accounts.sort((a, b) => Boolean(b.externalAccountId) - Boolean(a.externalAccountId))
  ok(res, { accounts: accounts.map(toPublic), directPlatforms: social.directPlatforms() })
}

// ── Connect by signing in on the platform ─────────────────────────────────────

/**
 * Problems at the provider are ours, not the customer's. They are never asked
 * for a card. Only people listed in BILLING_MANAGER_USER_IDS see what to do.
 */
const providerProblem = (req, res, err) => {
  if (err.statusCode) return apiError(res, err.message, err.statusCode)
  logger.error('Posting provider problem', { userId: req.user._id, code: err.code, status: err.httpStatus, err: err.message, details: err.details })
  if (err.httpStatus !== 402) {
    return apiError(res, 'We could not reach the connection service. Please try again in a moment.', 503)
  }
  const managers = (process.env.BILLING_MANAGER_USER_IDS || '').split(',').map((id) => id.trim())
  const details = managers.includes(String(req.user._id))
    ? { nextAction: err.details?.nextAction, dashboardUrl: err.details?.dashboardUrl }
    : null
  return apiError(res, 'New connections are paused for a short while. Please try again later.', 503, details)
}

const connectDirect = async (req, res) => {
  try {
    const authUrl = await social.connect(req.user, req.params.platform)
    ok(res, { authUrl, connected: !authUrl })
  } catch (err) {
    providerProblem(req, res, err)
  }
}

const syncAccounts = async (req, res) => {
  try {
    await social.syncAccounts(req.user)
  } catch (err) {
    return providerProblem(req, res, err)
  }
  return listAccounts(req, res)
}

// ── Connect with a cookie ─────────────────────────────────────────────────────

const connectAccount = async (req, res) => {
  const account = await cookieAccounts.saveCookie(req.user, req.body)
  created(res, { account: toPublic(account.toObject()) }, 'Account connected')
}

const createLinkCode = async (req, res) => {
  created(res, { code: await cookieAccounts.createLinkCode(req.user, req.body.platform) })
}

/** Called by the browser extension, which has a code but is not logged in. */
const linkAccount = async (req, res) => {
  const { username } = await cookieAccounts.linkWithCode(req.body)
  ok(res, { username }, 'Account connected')
}

const removeCookie = async (req, res) => {
  await cookieAccounts.removeCookie(req.user._id, req.params.id)
  ok(res, {}, 'Cookie removed')
}

// ── Disconnect account ────────────────────────────────────────────────────────

const disconnectAccount = async (req, res) => {
  const account = await PlatformAccount.findOne({ _id: req.params.id, user: req.user._id })
  if (!account) return notFound(res, 'Account not found')
  try {
    await social.disconnect(account)
  } catch (err) {
    return providerProblem(req, res, err)
  }
  // The cookie goes too. Nobody expects a disconnected account to stay usable
  Object.assign(account, {
    isActive: false, sessionFile: null, encryptedCredentials: null, externalAccountId: null, needsReconnect: false,
  })
  await account.save()
  ok(res, {}, 'Account disconnected')
}

// ── Verify cookie (test if stored session is still valid) ─────────────────────

const verifyCookie = async (req, res) => {
  const account = await PlatformAccount.findOne({ _id: req.params.id, user: req.user._id, isActive: true })
    .select('+encryptedCredentials')
  if (!account) return notFound(res, 'Account not found')

  let cookie
  try {
    cookie = decryptObject(account.encryptedCredentials)
  } catch (err) {
    return badRequest(res, `Failed to read stored cookie: ${err.message}`)
  }

  // Verification opens a real browser, so it costs a session like any other
  // run. Leaving it uncounted let repeated Verify clicks burn the hourly budget
  // invisibly, which is exactly what the guard exists to prevent.
  const gate = accountHealth.canRun(account, {
    kind: 'check',
    siblings: await accountHealth.findSiblings(account.platform, account.username),
  })
  // A checkpointed or throttled account may still be verified, since that is
  // how the user clears it. Only the volume budget applies here.
  if (!gate.ok && /budget|Too soon/i.test(gate.reason)) {
    return badRequest(res, gate.reason)
  }
  await accountHealth.recordSessionStart(account)

  try {
    const valid = await AutomationHub.verifyCookie({ platform: account.platform, cookie, sessionFile: null })
    account.isVerified = valid
    account.lastError  = valid ? null : 'Cookie verification failed — please refresh your cookie'

    if (valid) {
      // A successful live check is proof the account is usable again, so it
      // clears a stale checkpoint or cooldown. Without this the health flag is
      // a one-way door: set when a checkpoint is seen, never reset even after
      // the user resolves it in their browser.
      await accountHealth.clearHealth(account._id)
      for (const sib of await accountHealth.findSiblings(account.platform, account.username)) {
        if (String(sib._id) !== String(account._id)) await accountHealth.clearHealth(sib._id)
      }
      logger.info('verifyCookie: account healthy, health cleared', { username: account.username })
    }

    await account.save()
    ok(res, { valid, health: valid ? 'active' : account.health },
      valid ? 'Cookie is valid and the account is cleared for automation'
            : 'Cookie is expired or invalid')
  } catch (err) {
    account.isVerified = false
    account.lastError  = err.message
    await account.save()

    // A checkpoint is a distinct condition from a dead cookie and must be
    // recorded as such, on every row for this handle.
    if (err.code === 'CHECKPOINT' || /confirm that it'?s you|checkpoint/i.test(err.message)) {
      await accountHealth.recordFailure(account, err)
      return ok(res, { valid: false, health: 'checkpointed' },
        `${PLATFORM_LABELS[account.platform]} is asking this account to verify its identity. Complete it in a browser, then verify again.`)
    }

    ok(res, { valid: false, health: account.health }, `Verification failed: ${err.message}`)
  }
}

/**
 * Clear a checkpoint / cooldown without a live check.
 *
 * The escape hatch for when the user has resolved things in their browser and
 * just wants automation re-enabled. Verification is the better path because it
 * actually proves the account works, but this exists so a stale flag can never
 * permanently strand a working account.
 */
const clearAccountHealth = async (req, res) => {
  const account = await PlatformAccount.findOne({ _id: req.params.id, user: req.user._id })
  if (!account) return notFound(res, 'Account not found')

  await accountHealth.clearHealth(account._id)
  for (const sib of await accountHealth.findSiblings(account.platform, account.username)) {
    if (String(sib._id) !== String(account._id)) await accountHealth.clearHealth(sib._id)
  }

  const fresh = await PlatformAccount.findById(account._id).lean()
  logger.info('clearAccountHealth: reset by user', { username: account.username })
  ok(res, { account: fresh }, 'Account cleared for automation')
}

module.exports = {
  listAccounts, connectAccount, createLinkCode, linkAccount, removeCookie, disconnectAccount,
  verifyCookie, clearAccountHealth, connectDirect, syncAccounts,
}
