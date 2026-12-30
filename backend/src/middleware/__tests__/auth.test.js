const test = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')

process.env.JWT_SECRET = 'test-secret'
const User = require('../../models/User')
const { authenticate } = require('../auth.middleware')

const run = async (token, findUser) => {
  User.findById = () => ({ select: findUser })
  const res = { status(code) { this.code = code; return this }, json() { return this } }
  let passed = false
  await authenticate({ headers: { authorization: `Bearer ${token}` } }, res, () => { passed = true })
  return passed ? 'passed' : res.code
}
const token = jwt.sign({ id: 'u1' }, 'test-secret')

test('a database drop never looks like a bad login', async () => {
  assert.equal(await run(token, async () => { throw new Error('ENOTFOUND') }), 503)
})

test('real login problems are still refused', async () => {
  assert.equal(await run(token, async () => ({ isActive: true })), 'passed')
  assert.equal(await run(token, async () => null), 401)
  assert.equal(await run(token, async () => ({ isActive: false })), 401)
  assert.equal(await run('nonsense', async () => ({ isActive: true })), 401)
  assert.equal(await run(jwt.sign({ id: 'u1' }, 'test-secret', { expiresIn: -5 }), async () => ({ isActive: true })), 401)
})
