const { body } = require('express-validator')
const authService = require('../services/auth.service')
const { alertOwner } = require('../services/alert.service')
const { cloudinary } = require('../middleware/upload.middleware')
const logger = require('../utils/logger')
const { ok, created, error: apiError } = require('../utils/apiResponse')

const registerValidation = [
  body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 100 }),
  body('email').trim().isEmail().withMessage('Valid email required').normalizeEmail(),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
]

const loginValidation = [
  body('email').trim().isEmail().normalizeEmail(),
  body('password').isString().notEmpty(),
]

const register = async (req, res) => {
  const { name, email, password } = req.body
  const { user, accessToken, refreshToken } = await authService.register({ name, email, password })
  created(res, { user, accessToken, refreshToken }, 'Account created successfully')
}

const login = async (req, res) => {
  const { email, password } = req.body
  const { user, accessToken, refreshToken } = await authService.login({ email, password })
  ok(res, { user, accessToken, refreshToken }, 'Login successful')
}

const refresh = async (req, res) => {
  const { refreshToken } = req.body
  if (!refreshToken) return apiError(res, 'Refresh token required', 400)
  const tokens = await authService.refreshTokens(refreshToken)
  ok(res, tokens, 'Token refreshed')
}

const logout = async (req, res) => {
  await authService.logout(req.user._id)
  ok(res, {}, 'Logged out successfully')
}

const me = async (req, res) => {
  ok(res, { user: req.user })
}

const passwordValidation = [
  body('currentPassword').isString().notEmpty().withMessage('Enter your current password'),
  body('newPassword').isString().isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
]

const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body
  ok(res, await authService.changePassword(req.user._id, { currentPassword, newPassword }), 'Password changed')
}

const forgotValidation = [body('email').trim().isEmail().withMessage('Valid email required').normalizeEmail()]

const forgotPassword = async (req, res) => {
  // Not waited for: the time it takes would show whether the account exists
  authService.requestReset(req.body.email).catch((err) => {
    logger.error('Password reset email failed', { err: err.message })
    alertOwner('A password reset email could not be sent', err)
  })
  ok(res, {}, 'If this address has an account, a link is on its way.')
}

const resetValidation = [
  body('token').isString().isLength({ min: 64, max: 64 }).withMessage('This link is not complete. Open it again from the email.'),
  body('password').isString().isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
]

const resetPassword = async (req, res) => {
  await authService.resetPassword(req.body)
  ok(res, {}, 'Password changed. You can sign in now.')
}

const PHOTO_DATA_URL = /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i
const MAX_PHOTO_CHARS = 1024 * 1024

const updateProfile = async (req, res) => {
  const User = require('../models/User')
  const { name, avatarUrl } = req.body
  const updates = {}
  if (typeof name === 'string' && name.trim()) updates.name = name.trim().slice(0, 100)
  // A new photo arrives as image data, and removing it as an empty string. Any
  // other address is ignored: only our own copy may be stored.
  if (avatarUrl === '') updates.avatarUrl = null
  else if (typeof avatarUrl === 'string' && avatarUrl.startsWith('data:')) {
    if (avatarUrl.length > MAX_PHOTO_CHARS || !PHOTO_DATA_URL.test(avatarUrl)) return apiError(res, 'Use a PNG, JPG or WebP photo', 400)
    try {
      // One file per user, so a new photo replaces the old one
      const file = await cloudinary.uploader.upload(avatarUrl, { folder: 'postflow/avatars', public_id: String(req.user._id), overwrite: true, invalidate: true })
      updates.avatarUrl = file.secure_url
    } catch (err) {
      logger.warn('Profile photo upload failed', { status: err.http_code, err: err.message })
      return apiError(res, 'Your photo could not be saved. Please try again.', 502)
    }
  }
  const user = await User.findByIdAndUpdate(req.user._id, updates, { new: true })
  ok(res, { user }, 'Profile updated')
}

module.exports = { register, login, refresh, logout, me, updateProfile, changePassword, forgotPassword, resetPassword, forgotValidation, resetValidation, registerValidation, loginValidation, passwordValidation }
