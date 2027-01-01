const jwt = require('jsonwebtoken')
const User = require('../models/User')
const logger = require('../utils/logger')
const { unauthorized, forbidden, error } = require('../utils/apiResponse')

/**
 * Verifies the Bearer JWT in Authorization header.
 * Attaches req.user (full User document, no password).
 */
const authenticate = async (req, res, next) => {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return unauthorized(res, 'No token provided')
  }
  let payload
  try {
    payload = jwt.verify(header.slice(7), process.env.JWT_SECRET)
  } catch (err) {
    return unauthorized(res, err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token')
  }
  try {
    const user = await User.findById(payload.id).select('-password -refreshTokenHash')
    if (!user || !user.isActive) return unauthorized(res, 'Account not found or inactive')
    if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) return unauthorized(res, 'Password changed, please sign in again')
    req.user = user
  } catch (err) {
    // The token is fine and the database is not. A 401 here would sign the user
    // out every time the connection drops for a moment.
    logger.error('Could not check the user', { err: err.message })
    return error(res, 'We could not reach the server. Please try again in a moment.', 503)
  }
  next()
}

/**
 * Optional authentication — attaches req.user if a valid token is present,
 * but does not block the request if no token is found.
 */
const optionalAuth = async (req, res, next) => {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) return next()
  try {
    const token = header.slice(7)
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    req.user = await User.findById(payload.id).select('-password -refreshTokenHash')
  } catch {
    /* ignore invalid token in optional mode */
  }
  next()
}

/** After authenticate. The role comes from the database on every request, never from the token. */
const requireSuperAdmin = (req, res, next) =>
  (req.user?.role === 'superadmin' ? next() : forbidden(res, 'Only for administrators'))

module.exports = { authenticate, optionalAuth, requireSuperAdmin }
