const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcryptjs')

process.env.JWT_SECRET = 'a'
process.env.JWT_REFRESH_SECRET = 'b'
const User = require('../../models/User')
const { changePassword } = require('../auth.service')
const { authenticate } = require('../../middleware/auth.middleware')

const findById = User.findById
let user
beforeEach(() => {
  user = new User({ name: 'Ada', email: 'ada@example.com', password: bcrypt.hashSync('old-password', 4) })
  user.save = async () => { user.saved = true }
  User.findById = () => ({ select: async () => user })
})
afterEach(() => { User.findById = findById })

const check = async (token) => {
  let status = 200
  const res = { status: (code) => { status = code; return res }, json: () => res }
  await authenticate({ headers: { authorization: `Bearer ${token}` } }, res, () => {})
  return status
}

test('a wrong current password changes nothing and keeps the session', async () => {
  await assert.rejects(changePassword(user._id, { currentPassword: 'nope', newPassword: 'new-password' }), { statusCode: 400 })
  assert.equal(user.saved, undefined)
  assert.equal(user.passwordChangedAt, null)
})

test('a new password signs out other devices and keeps this one in', async () => {
  const older = jwt.sign({ id: user._id, iat: Math.floor(Date.now() / 1000) - 60 }, 'a')
  assert.equal(await check(older), 200)
  const { accessToken } = await changePassword(user._id, { currentPassword: 'old-password', newPassword: 'new-password' })
  assert.equal(user.password, 'new-password')
  assert.equal(user.saved, true)
  assert.equal(await check(older), 401)
  assert.equal(await check(accessToken), 200)
})
