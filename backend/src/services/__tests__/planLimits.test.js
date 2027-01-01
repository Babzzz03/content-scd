const test = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'test'
const { leadsLeft } = require('../../utils/planLimits')
const { leadsWanted } = require('../leadGen.service')

const user = (plan, used = 0) => ({ plan, usage: { leadsThisMonth: used } })
const campaign = { targetLeadCount: 100, stats: { qualified: 30 } }

const withChecks = (value, run) => {
  const before = process.env.DISABLE_PLAN_CHECKS
  process.env.DISABLE_PLAN_CHECKS = value
  try { run() } finally {
    if (before === undefined) delete process.env.DISABLE_PLAN_CHECKS
    else process.env.DISABLE_PLAN_CHECKS = before
  }
}

test('leads are counted by plan', () => withChecks('false', () => {
  assert.throws(() => leadsLeft(user('free')), /not part of the Free plan/)
  assert.throws(() => leadsLeft(user('pro', 1000)), /all 1000 leads/)
  assert.equal(leadsLeft(user('pro', 990)), 10)
  assert.equal(leadsLeft(user('agency', 5000)), Infinity)
  assert.equal(leadsWanted(campaign, user('pro', 990)), 10)
}))

test('with plan checks off, only the target of the campaign counts', () => withChecks('true', () => {
  assert.equal(leadsWanted(campaign, user('free')), 70)
}))
