/**
 * Accounts connected with a session cookie, whether it was pasted in or sent by
 * the browser extension. Both ways go through saveCookie, so both get the same rules.
 */
const crypto = require('crypto')
const LinkCode = require('../models/LinkCode')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const accountHealth = require('./accountHealth.service')
const social = require('./social.service')
const { encryptObject, decryptObject } = require('./encryption.service')
const logger = require('../utils/logger')

const COOKIE_NAMES = { x: 'auth_token', linkedin: 'li_at', instagram: 'sessionid' }
const CODE_LIFETIME = 2 * 60 * 1000

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const hash = (code) => crypto.createHash('sha256').update(code).digest('hex')
const isSame = (a, b) => a.toLowerCase() === b.toLowerCase()

/** A cookie that cannot be read counts as a different one: it has to be replaced anyway */
const readCookie = (account) => {
  if (!account?.encryptedCredentials) return null
  try {
    return decryptObject(account.encryptedCredentials).cookieValue
  } catch (err) {
    logger.warn('Stored cookie could not be read', { accountId: account._id, err: err.message })
    return ''
  }
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const saveCookie = async (user, { platform, username, cookie }) => {
  if (!Object.hasOwn(COOKIE_NAMES, platform)) throw fail('Invalid platform')
  const name = typeof username === 'string' ? username.trim().replace(/^@/, '') : ''
  const value = typeof cookie === 'string' ? cookie.trim() : ''
  if (!/^\S{1,100}$/.test(name)) throw fail('Please enter your username, without spaces')
  // Anything else would be a whole cookie header, or not a cookie at all
  if (!/^[^\s;,]{10,4096}$/.test(value)) throw fail('That does not look like a session cookie')

  if (!(await social.hasRoomFor(user, platform))) throw fail(social.noRoomMessage(user), 403)

  const rows = await PlatformAccount.find({ user: user._id, platform }).select('+encryptedCredentials')
  const existing = rows.find((row) => isSame(row.username, name))
  // Running campaigns belong to that account, so swapping it is the user's decision
  const other = rows.find((row) => row !== existing && row.isActive && row.encryptedCredentials)
  if (other) {
    throw fail(`@${other.username} is already connected here, and this is @${name}. Remove @${other.username} first if you want to switch.`, 409)
  }

  const previous = existing && readCookie(existing)
  const account = existing || new PlatformAccount({ user: user._id, platform, username: name, displayName: name })
  Object.assign(account, {
    encryptedCredentials: encryptObject({ cookieName: COOKIE_NAMES[platform], cookieValue: value }),
    isActive: true,
    isVerified: false,
    // The next run must start from this cookie, not from the old session
    sessionFile: null,
  })
  await account.save()

  // A new cookie means the user signed in again, which is what a checkpoint asks
  // for. Sending the same cookie twice proves nothing, so then the stop stays.
  const isFresh = previous != null ? previous !== value : account.health === 'disabled'
  if (isFresh) {
    await accountHealth.clearHealth(account._id)
    for (const sibling of await accountHealth.findSiblings(platform, account.username)) {
      if (String(sibling._id) !== String(account._id)) await accountHealth.clearHealth(sibling._id)
    }
  }
  return account
}

/** Forget the cookie, and keep the account when it is also connected by signing in. */
const removeCookie = async (userId, accountId) => {
  const account = await PlatformAccount.findOne({ _id: accountId, user: userId })
  if (!account) throw fail('Account not found', 404)
  Object.assign(account, {
    encryptedCredentials: null, sessionFile: null, isVerified: false, isActive: Boolean(account.externalAccountId),
  })
  await account.save()
}

// ─── From the browser extension ───────────────────────────────────────────────

const createLinkCode = async (user, platform) => {
  if (!Object.hasOwn(COOKIE_NAMES, platform)) throw fail('Invalid platform')
  const code = crypto.randomBytes(32).toString('hex')
  await LinkCode.create({ codeHash: hash(code), user: user._id, platform, expiresAt: new Date(Date.now() + CODE_LIFETIME) })
  return code
}

/** The code decides the user and the platform. Nothing the extension sends can. */
const linkWithCode = async ({ code, cookie, username }) => {
  const expired = 'This connection request has expired. Press Connect again.'
  if (typeof code !== 'string') throw fail(expired)
  // Deleting is what makes it work once, also when two requests arrive together.
  // Mongo clears old codes about once a minute, so the time is checked here too.
  const link = await LinkCode.findOneAndDelete({ codeHash: hash(code), expiresAt: { $gt: new Date() } })
  const user = link && await User.findById(link.user)
  if (!user?.isActive) throw fail(expired)
  return saveCookie(user, { platform: link.platform, username, cookie })
}

module.exports = { saveCookie, removeCookie, createLinkCode, linkWithCode }
