const jwt = require('jsonwebtoken')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const User = require('../models/User')
const email = require('./email.service')
const logger = require('../utils/logger')

// ─── Token helpers ────────────────────────────────────────────────────────────

const signAccessToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  })

const signRefreshToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRE || '30d',
  })

const hashToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex')

// ─── Service methods ──────────────────────────────────────────────────────────

const register = async ({ name, email, password }) => {
  const existing = await User.findOne({ email: email.toLowerCase() })
  if (existing) throw Object.assign(new Error('Email already registered'), { statusCode: 409 })

  const user = await User.create({ name, email, password })
  logger.info('New user registered', { userId: user._id, email: user.email })

  const accessToken = signAccessToken(user._id)
  const refreshToken = signRefreshToken(user._id)
  user.refreshTokenHash = hashToken(refreshToken)
  await user.save()

  return { user, accessToken, refreshToken }
}

/** Checked when there is no such user, so the answer takes as long and gives nothing away */
const NOBODY = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12)

const login = async ({ email, password }) => {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password +refreshTokenHash')
  if (!user || !user.isActive) {
    await bcrypt.compare(password, NOBODY)
    throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 })
  }

  const valid = await user.comparePassword(password)
  if (!valid) throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 })

  user.lastLoginAt = new Date()
  const accessToken = signAccessToken(user._id)
  const refreshToken = signRefreshToken(user._id)
  user.refreshTokenHash = hashToken(refreshToken)
  await user.save()

  // Strip sensitive fields
  const userObj = user.toJSON()

  return { user: userObj, accessToken, refreshToken }
}

const refreshTokens = async (refreshToken) => {
  let payload
  try {
    payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET)
  } catch {
    throw Object.assign(new Error('Invalid or expired refresh token'), { statusCode: 401 })
  }

  const user = await User.findById(payload.id).select('+refreshTokenHash')
  if (!user || !user.isActive) throw Object.assign(new Error('User not found'), { statusCode: 401 })
  if (user.refreshTokenHash !== hashToken(refreshToken)) {
    throw Object.assign(new Error('Refresh token reuse detected — please log in again'), { statusCode: 401 })
  }

  const newAccessToken = signAccessToken(user._id)
  const newRefreshToken = signRefreshToken(user._id)
  user.refreshTokenHash = hashToken(newRefreshToken)
  await user.save()

  return { accessToken: newAccessToken, refreshToken: newRefreshToken }
}

const logout = async (userId) => {
  await User.findByIdAndUpdate(userId, { refreshTokenHash: null })
}

/** Ends every other session too: someone changing a password may be locking a stranger out. */
const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await User.findById(userId).select('+password')
  // 400 and not 401: the session is fine, and a 401 would sign the user out
  if (!(await user.comparePassword(currentPassword))) throw Object.assign(new Error('Your current password is not correct'), { statusCode: 400 })

  user.password = newPassword
  // Token times are whole seconds, so round down or the new token is refused too
  user.passwordChangedAt = new Date(Math.floor(Date.now() / 1000) * 1000)
  const accessToken = signAccessToken(user._id)
  const refreshToken = signRefreshToken(user._id)
  user.refreshTokenHash = hashToken(refreshToken)
  await user.save()
  logger.info('Password changed', { userId: user._id })
  return { accessToken, refreshToken }
}

// ─── Forgotten password ───────────────────────────────────────────────────────

const RESET_LIFETIME_MS = 60 * 60_000
/** Nobody can fill somebody else's inbox with these */
const RESET_AGAIN_MS = 2 * 60_000

/**
 * Sends a link when this address has an account. The caller is told nothing
 * either way, or anyone could find out who uses PostFlow.
 */
const requestReset = async (address, now = Date.now()) => {
  const token = crypto.randomBytes(32).toString('hex')
  const user = await User.findOneAndUpdate(
    {
      email: address.toLowerCase(), isActive: true,
      $or: [{ resetTokenExpiresAt: null }, { resetTokenExpiresAt: { $lt: new Date(now + RESET_LIFETIME_MS - RESET_AGAIN_MS) } }],
    },
    { resetTokenHash: hashToken(token), resetTokenExpiresAt: new Date(now + RESET_LIFETIME_MS) }
  )
  if (!user) return
  // After the #, so it never reaches a server log or another website
  const url = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password#${token}`
  if (!email.isConfigured()) {
    logger.error('A password reset was asked for, but email is not set up')
    // On your own computer the link in the log is enough to go on
    if (process.env.NODE_ENV === 'development') logger.info(`Reset link: ${url}`)
    return
  }
  await email.sendEmail({
    to: user.email,
    subject: 'Choose a new PostFlow password',
    lines: [
      `Hello ${user.name},`,
      'You asked to choose a new password. The link below works once, for one hour.',
      'Was this not you? Then you can ignore this email. Your password stays as it is.',
    ],
    button: { label: 'Choose a new password', url },
  })
}

/** Signs everybody out, everywhere. The link may have been asked for because a stranger got in. */
const resetPassword = async ({ token, password }) => {
  // Taking the token away and finding it is one step, so it can only work once
  const user = await User.findOneAndUpdate(
    { resetTokenHash: hashToken(token), resetTokenExpiresAt: { $gt: new Date() }, isActive: true },
    { resetTokenHash: null, resetTokenExpiresAt: null }
  )
  if (!user) throw Object.assign(new Error('This link has expired or was already used. Ask for a new one.'), { statusCode: 400 })
  user.password = password
  user.passwordChangedAt = new Date(Math.floor(Date.now() / 1000) * 1000)
  user.refreshTokenHash = null
  await user.save()
  logger.info('Password reset', { userId: user._id })
}

module.exports = { requestReset, resetPassword, register, login, refreshTokens, logout, changePassword }
