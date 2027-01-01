const test = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY ||= 'test'
const { authenticate, requireSuperAdmin } = require('../auth.middleware')
const router = require('../../routes/admin.routes')

const run = (user) => {
  const res = { status(code) { this.code = code; return this }, json() { return this } }
  let passed = false
  requireSuperAdmin({ user }, res, () => { passed = true })
  return passed ? 'passed' : res.code
}

test('only a super admin gets in', () => {
  assert.equal(run({ role: 'superadmin' }), 'passed')
  for (const user of [{ role: 'user' }, {}, undefined, { role: 'SUPERADMIN' }, { plan: 'agency' }]) assert.equal(run(user), 403)
})

test('every admin address stands behind that check', () => {
  const handlers = router.stack.map((layer) => layer.route ? 'route' : layer.handle)
  const first = handlers.indexOf('route')
  assert.ok(handlers.indexOf(authenticate) >= 0 && handlers.indexOf(authenticate) < handlers.indexOf(requireSuperAdmin))
  assert.ok(handlers.indexOf(requireSuperAdmin) < first)
})
