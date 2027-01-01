const test = require('node:test')
const assert = require('node:assert/strict')
const cal = require('../strategyCalendar')

const ALL = ['x', 'linkedin', 'instagram']
const base = { startDate: '2027-01-04', timeline: '3-months', platforms: ['x', 'instagram'], workload: 'steady', goals: ['grow-followers'] }

test('the weekly work adds up to the hours the owner has', () => {
  for (const workload of Object.keys(cal.WORKLOADS)) {
    const { routine, hoursPerWeek } = cal.buildCalendar({ ...base, workload })
    assert.equal(routine.reduce((sum, r) => sum + r.minutes, 0), hoursPerWeek * 60)
  }
})

test('every week has the promised posts, whatever day it starts', () => {
  for (const workload of Object.keys(cal.WORKLOADS)) for (const platforms of [['x'], ['linkedin'], ALL]) for (let i = 0; i < 7; i++) {
    const startDate = cal.addDays('2027-01-04', i)
    const slots = cal.planSlots({ startDate, weeks: 13, platforms, workload })
    for (let week = 1; week <= 13; week++) {
      const own = slots.filter((s) => s.week === week)
      assert.equal(own.length, cal.WORKLOADS[workload].posts)
      assert.ok(own.every((s) => s.date >= cal.weekStart(startDate, week) && s.date <= cal.weekEnd(startDate, week)))
    }
    const counts = platforms.map((p) => slots.filter((s) => s.platform === p).length)
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `uneven: ${counts}`)
    assert.equal(new Set(slots.map((s) => `${s.date} ${s.time} ${s.platform}`)).size, slots.length, 'two at the same moment')
    assert.ok(slots.every((s) => s.platform !== 'linkedin' || ![0, 6].includes(cal.weekdayOf(s.date))))
  }
})

test('phases and check days cover the plan without a gap', () => {
  for (const timeline of Object.keys(cal.WEEKS)) {
    const { phases, checkpoints, weeks, endDate, startDate } = cal.buildCalendar({ ...base, timeline })
    assert.equal(phases[0].startDate, startDate)
    assert.equal(phases[2].endDate, endDate)
    for (const i of [1, 2]) assert.equal(phases[i].startDate, cal.addDays(phases[i - 1].endDate, 1))
    assert.ok(phases.every((p) => p.toWeek >= p.fromWeek))
    assert.equal(checkpoints.at(-1).date, endDate)
    assert.ok(checkpoints.every((c) => c.week <= weeks))
  }
  assert.equal(cal.buildCalendar(base).endDate, '2027-04-04')
})

test('the day by day plan comes in parts that end exactly at the end', () => {
  for (const weeks of Object.values(cal.WEEKS)) {
    let done = 0
    for (let part; (part = cal.nextBlock(done, weeks)); done = part.toWeek) assert.equal(part.fromWeek, done + 1)
    assert.equal(done, weeks)
  }
  assert.deepEqual(cal.nextBlock(8, 13), { fromWeek: 9, toWeek: 13 })
})

test('pillars follow their weight and do not bunch up', () => {
  const slots = cal.planSlots({ startDate: '2027-01-04', weeks: 4, platforms: ['x'], workload: 'steady' })
  const spread = cal.spreadPillars(slots, [{ share: 2 }, { share: 1 }, { share: 1 }])
  assert.deepEqual([0, 1, 2].map((p) => spread.filter((s) => s.pillar === p).length), [10, 5, 5])
  assert.ok(spread.every((s, i) => i < 2 || !(s.pillar === spread[i - 1].pillar && s.pillar === spread[i - 2].pillar)))
})

test('one post falls on launch day, and the week keeps its number of posts', () => {
  for (let i = 0; i < 28; i++) {
    const launchDate = cal.addDays('2027-01-04', i)
    const slots = cal.planSlots({ startDate: '2027-01-04', weeks: 4, platforms: ALL, workload: 'light', launchDate })
    assert.deepEqual(slots.filter((s) => s.isLaunch).map((s) => s.date), [launchDate])
    assert.equal(slots.length, 12)
    assert.ok(slots.every((s, n) => !n || s.date >= slots[n - 1].date), `out of order for ${launchDate}`)
    assert.equal(new Set(slots.map((s) => s.date)).size, 12)
  }
})

test('targets use their own numbers and real days', () => {
  const { targets } = cal.buildCalendar({ ...base, followers: { x: 1000 } })
  const [x, instagram] = targets.filter((t) => t.metric.startsWith('Followers'))
  assert.match(x.target, /^From 1,000 to 1,15\d by Sunday 4 April 2027$/)
  assert.match(instagram.target, /Write down your number on Monday 4 January 2027/)
  assert.match(targets[0].target, /5 every week, 65 by/)
  assert.equal(cal.followerGoal(0, 13), 45)
})

test('dates', () => {
  assert.ok(cal.isDay('2028-02-29'))
  assert.ok(!cal.isDay('2027-02-29') && !cal.isDay('tomorrow') && !cal.isDay(undefined))
  assert.equal(cal.weekOf('2027-01-04', '2027-01-11', 4), 2)
  assert.equal(cal.weekOf('2027-01-04', '2027-02-01', 4), null)
  assert.equal(cal.weekOf('2027-01-04', '2027-01-03', 4), null)
})
