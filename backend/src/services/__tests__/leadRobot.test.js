const { test } = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY ||= 'test'
const health = require('../accountHealth.service')
const { OUTREACH } = require('../../config/constants')

const DAY = 24 * 60 * 60_000
const NOW = Date.UTC(2027, 0, 10, 12)
const row = (extra) => ({ isActive: true, health: 'active', dmDay: null, dmsToday: 0, dmDays: 0, save: async () => {}, ...extra })

// ─── Slow start ───

test('a new account starts with five messages, however many campaigns it has', () => {
  assert.deepEqual(health.dmAllowance([row()], { now: NOW }), { cap: 5, sent: 0, left: 5 })
  // The same handle, connected by two PostFlow users
  const both = [row({ dmDay: '2027-01-10', dmsToday: 3 }), row({ dmDay: '2027-01-10', dmsToday: 2 })]
  assert.equal(health.dmAllowance(both, { now: NOW }).left, 0)
})

test('it grows with days that were really used, not with time', async () => {
  const account = row()
  for (let day = 0; day < 3; day++) await health.recordDm(account, NOW + day * DAY)
  assert.equal(health.dmAllowance([account], { now: NOW + 2 * DAY }).cap, OUTREACH.dm.warmupSchedule[2])
  // A month of silence is no practice
  assert.equal(health.dmAllowance([account], { now: NOW + 40 * DAY }).cap, OUTREACH.dm.warmupSchedule[3])
})

test('nobody goes over the hard limit', () => {
  const old = row({ dmDays: 500 })
  assert.equal(health.dmAllowance([old], { now: NOW }).cap, OUTREACH.dm.dailyCapMax)
  assert.equal(health.dmAllowance([row()], { now: NOW, useWarmup: false }).cap, OUTREACH.dm.dailyCapMax)
})

// ─── In the customer's own browser ───

test('an identity check stops that browser too, a missing cookie does not', () => {
  const check = (extra) => health.canRun(row({ sessionWindowAt: new Date(), profileWindowAt: new Date(), sessionsThisHour: 0, profileFetchesThisHour: 0, ...extra }), { kind: 'dm', isOwnBrowser: true }).ok
  assert.equal(check({ health: 'checkpointed' }), false)
  assert.equal(check({ health: 'rate_limited', cooldownUntil: new Date(Date.now() + DAY) }), false)
  assert.equal(check({ health: 'disabled' }), true)
  assert.equal(check({ sessionsThisHour: 99, lastUsedAt: new Date() }), true)
})
