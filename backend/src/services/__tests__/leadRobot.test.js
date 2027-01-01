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

test('a message that was not sent after all gives its place back', async () => {
  const account = row({ dmDays: 1, dmDay: '2027-01-09', dmsToday: 4 })
  await health.recordDm(account, NOW)
  await health.takeBackDm(account, NOW)
  assert.deepEqual(health.dmAllowance([account], { now: NOW }), { cap: OUTREACH.dm.warmupSchedule[2], sent: 0, left: OUTREACH.dm.warmupSchedule[2] })
  // Nothing was sent that day, so it is no practice either
  assert.equal(health.dmAllowance([account], { now: NOW + DAY }).cap, OUTREACH.dm.warmupSchedule[2])
  // Yesterday's message says nothing about today
  await health.recordDm(account, NOW + DAY)
  await health.takeBackDm(account, NOW)
  assert.equal(account.dmsToday, 1)
})

// ─── In the customer's own browser ───

test('an identity check stops that browser too, a missing cookie does not', () => {
  const check = (extra) => health.canRun(row({ sessionWindowAt: new Date(), profileWindowAt: new Date(), sessionsThisHour: 0, profileFetchesThisHour: 0, ...extra }), { kind: 'discovery', isOwnBrowser: true }).ok
  assert.equal(check({ health: 'checkpointed' }), false)
  assert.equal(check({ health: 'rate_limited', cooldownUntil: new Date(Date.now() + DAY) }), false)
  assert.equal(check({ health: 'disabled' }), true)
  assert.equal(check({ sessionsThisHour: 99, lastUsedAt: new Date() }), true)
})

// ─── Finding leads on public pages ───

const { topicsOf, leadFromPosts, postedAt } = require('../leadRobot.service')
const { passesHardFilters, scoreLead, extractContact, detectHasWebsite } = require('../leadScoring.service')

test('topics are written the way Instagram names its pages', () => {
  assert.deepEqual(topicsOf({ niches: ['Web design', 'Café'], locations: ['Lagos'], generatedQueries: ['#webdesign', '!!'] }),
    ['web-design', 'cafe', 'webdesign', 'web-design-lagos', 'cafe-lagos'])
})

test('a post code tells when it was posted', () => {
  // Instagram says 1778939058 for this one. The code is given out when the upload starts
  assert.ok(Math.abs(postedAt('DYZs_xXIi3n') - 1_778_939_058_000) < 10 * 60_000)
})

const posts = [
  { code: 'DYZs_xXIi3n', username: 'Good_One', name: '𝐆𝐨𝐨𝐝 𝐎𝐧𝐞', isVerified: false, caption: 'We design in Lagos. Mail hi@good.com. Ask @other.studio' },
  { code: 'DhmumDfiIwP', username: 'good_one', name: '', isVerified: false, caption: 'Newest. Call +234 803 123 4567' },
  { code: 'DhKvwwlE3P2', username: 'somebody_else', name: 'No', isVerified: true, caption: 'www.not-theirs.com' },
]
const lead = leadFromPosts(posts, { username: 'good_one', topic: 'web-design' }, { niches: ['web design'], locations: ['Lagos', 'Abuja'] })

test('a lead holds only what their own posts say', () => {
  assert.equal(lead.fullName, 'Good One')
  assert.ok(lead.recentPosts.startsWith('- Newest.') && !lead.recentPosts.includes('not-theirs'))
  assert.equal(lead.lastPostAt.toISOString().slice(0, 10), '2026-12-31')
  assert.deepEqual([lead.location, lead.isVerified, lead.followers], ['Lagos', false, null])
  const { email, phone } = extractContact(lead)
  assert.deepEqual([email, phone], ['hi@good.com', '+234 803 123 4567'])
  assert.equal(leadFromPosts(posts, { username: 'gone', topic: 'x' }, { niches: [], locations: [] }), null)
})

test('what we do not know never counts against a lead, nor for it', () => {
  const strict = { requireNoWebsite: true, requireBusinessAccount: true, requireContactInfo: true, minFollowers: 500, minPosts: 10, bioKeywords: ['cake'] }
  assert.equal(passesHardFilters(lead, strict).pass, true)
  assert.ok(scoreLead(lead).reasons.every((r) => !/No website|small following|Empty bio/i.test(r)))
  // An email address or a handle is not a website. A real address is
  assert.equal(detectHasWebsite(lead), false)
  assert.equal(passesHardFilters({ ...lead, recentPosts: 'See www.good.com' }, strict).pass, false)
  // Known to be dormant is known
  assert.equal(passesHardFilters({ ...lead, lastPostAt: new Date('2020-01-01') }, { activeWithinDays: 60 }).pass, false)
})

// ─── Nobody is written to by a program ───

test('the extension can only read public pages and wait', () => {
  const { readFileSync } = require('node:fs')
  const hands = readFileSync(require('node:path').join(__dirname, '../../../../browser-extension/leads/instagram.js'), 'utf8')
  const steps = hands.slice(hands.indexOf('const DO = {'), hands.indexOf('const runRobot'))
  assert.deepEqual([...steps.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]), ['get', 'wait'])
  assert.ok(!/\.click\(|execCommand|dispatchEvent|writeText|setValue|credentials: "include"/.test(hands))
})

test('the server has no task for messages', () => {
  const Instagram = require('../../../automation/platforms/instagram/InstagramAutomation')
  assert.ok(!/send-dm|check-replies/.test(Instagram.toString()))
})

// ─── The comment before the message ───

test('the post to comment on is the newest one that says something', () => {
  const quiet = { code: 'DhmumDfiIwQ', username: 'good_one', caption: '#design #lagos @friend' }
  const found = leadFromPosts([quiet, ...posts], { username: 'good_one', topic: 'x' }, { niches: [], locations: [] })
  assert.deepEqual(found.firstComment, { postUrl: 'https://www.instagram.com/p/DhmumDfiIwP/', postText: 'Newest. Call +234 803 123 4567' })
  assert.equal(leadFromPosts([quiet], { username: 'good_one', topic: 'x' }, { niches: [], locations: [] }).firstComment, undefined)
})

test('a message waits for the day after the comment, unless that is switched off', () => {
  const { readyFilter } = require('../leadFirstComment.service')
  const [, , commented] = readyFilter({ messageSettings: {} }, NOW).$or
  assert.equal(NOW - commented['firstComment.commentedAt'].$lte, OUTREACH.dm.afterCommentMs)
  assert.deepEqual(readyFilter({ messageSettings: { commentFirst: false } }), {})
  assert.deepEqual(readyFilter({ source: 'google_maps' }), {})
})
