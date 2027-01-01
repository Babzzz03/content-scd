const test = require('node:test')
const assert = require('node:assert/strict')
const { OpenAI } = require('openai')

process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'test'

// ─── Fake model ───
let answer = () => '{}'
let asked = []
OpenAI.Chat.Completions.prototype.create = async ({ messages }) => {
  asked.push(messages[1].content)
  return { choices: [{ message: { content: JSON.stringify(answer(messages[1].content, asked.length)) } }] }
}

const { readInput, writeAdvice, writeBlock, problemIn, factsIn, keepSound, toolsFor } = require('../strategy.service')
const { buildCalendar } = require('../strategyCalendar')

const TODAY = '2027-01-01'
const body = { goals: ['lead-generation'], platforms: ['instagram'], startDate: '2027-01-04', timeline: '1-month', workload: 'light' }
const input = readInput(body, TODAY)
const calendar = buildCalendar(input)

const pillar = (name) => ({ name, description: 'd', why: 'w', share: 1, topics: [{ title: `${name} one`, platform: 'x', postType: 'reel', kind: 'nope', needs: 'empty' }] })
const good = (extra = {}) => ({
  overview: 'Show the cakes.', knownFor: 'cakes', assumptions: [],
  firstWeek: [1, 3, 5].map((day) => ({ day, task: `Do thing ${day}`, minutes: 20, doneWhen: 'x' })),
  contentPillars: ['A', 'B', 'C'].map(pillar),
  growthTactics: [1, 2, 99].map((week) => ({ title: `T${week}`, steps: ['one', 'two'], week })),
  phases: [1, 2, 3].map(() => ({ focus: 'f', doneWhen: 'd', milestones: [{ week: 1, action: 'a' }, { week: 90, action: 'b' }] })),
  tools: [{ id: 'capcut', use: 'cut videos' }, { id: 'hootsuite', use: 'schedule' }, { id: 'meta-ads', use: 'ads' }],
  ...extra,
})
const write = (...answers) => {
  asked = []
  answer = (_, n) => answers[Math.min(n, answers.length) - 1]
  return writeAdvice({ input, calendar, brandVoice: null, recentPosts: [] })
}

test('only what we know gets in', () => {
  assert.throws(() => readInput({ ...body, goals: ['fame'] }, TODAY), /at least one goal/)
  assert.throws(() => readInput({ ...body, startDate: '2026-12-01' }, TODAY), /start day/)
  assert.throws(() => readInput({ ...body, startDate: { $gt: '' } }, TODAY), /start day/)
  assert.equal(readInput({ ...body, startDate: '2026-12-31' }, TODAY).startDate, '2026-12-31')
  assert.throws(() => readInput({ ...body, goals: ['product-launch'], launchDate: '2027-03-01' }, TODAY), /launch day/)
  const odd = readInput({ ...body, workload: 'constructor', followers: { instagram: '12', x: 5 } }, TODAY)
  assert.deepEqual([odd.workload, odd.followers, odd.launchDate], ['steady', {}, null])
  assert.deepEqual(readInput({ ...body, followers: { instagram: 0 } }, TODAY).followers, { instagram: 0 })
})

test('numbers nobody gave are found, and the ones they gave are fine', () => {
  const facts = factsIn('We have 1,200 customers and cakes from ₦45,000. 50% deposit.')
  for (const bad of ['Get 500 clicks.', 'You will get 5 customers.', 'Write to 400 users.', 'Save 10x.', 'You gain 1 customer.', 'Grow by 30%.', 'It is 3x faster.', 'Only ₦20,000.', 'Reach 10k followers.', 'Schedule it in Hootsuite.', 'Post 3 times a week.', 'Share two posts per day.', 'The question we get most is price.', 'Most couples ask us when to order.', 'One thing people ask me is the rate.', 'I built this because I got tired.', 'The four questions I get asked most.']) {
    assert.ok(problemIn(bad, facts), bad)
  }
  for (const fine of ['We have 1,200 customers.', 'From ₦45,000.', 'Pay 50% first.', 'Pick 5 posts from the last day.', 'Call five agencies.', 'Write to 5 customers.', 'Make a list of 10 users.', 'Make a list. Read it once a day. Then post it.', 'Ask one customer a week.', 'Ask us anything.', 'Ask me about your order.', 'A bit of time helps.']) {
    assert.equal(problemIn(fine, facts), '', fine)
  }
  assert.equal(keepSound('Show the cake. It sells 40% more. Ask for the date.', facts), 'Show the cake. Ask for the date.')
  assert.deepEqual(keepSound({ steps: ['Good', 'Gain 900 followers'] }, facts), { steps: ['Good'] })
})

test('weeks stay in their phase, and tools, platforms and kinds are ones that exist', async () => {
  const advice = await write(good())
  assert.equal(asked.length, 1)
  assert.deepEqual(advice.phases.map((p) => p.milestones.map((m) => m.week)), [[1, 1], [2, 3], [4, 4]])
  assert.equal(advice.growthTactics.at(-1).week, 4)
  assert.deepEqual(advice.tools.map((t) => t.name), ['CapCut'])
  assert.deepEqual(advice.contentPillars[0].topics[0], { title: 'A one', platform: 'instagram', postType: 'carousel', kind: 'educate', needs: '' })
  assert.ok(toolsFor({ budget: 'low', platforms: ['instagram'] }).some(([id]) => id === 'meta-ads'))
})

test('a thin or invented answer is sent back once, and what stays wrong is cut', async () => {
  const invented = good({ overview: 'Show the cakes. You will gain 900 followers.' })
  assert.equal((await write(invented, good())).overview, 'Show the cakes.')
  assert.match(asked[1], /"900 followers" is a number nobody gave you/)
  assert.equal((await write(invented, invented)).overview, 'Show the cakes.')
  assert.equal(asked.length, 2)
  // A complete first answer is better than an empty second one
  assert.equal((await write(invented, {})).contentPillars.length, 3)
  await assert.rejects(write({}, {}), /could not finish/)
})

test('the first week fits in the time they have', async () => {
  const advice = await write(good({ firstWeek: [1, 2, 3, 4].map((day) => ({ day, task: `t${day}`, minutes: 30 })) }))
  assert.equal(advice.firstWeek.length, 2)
})

// ─── Day by day ───

const planWith = async (reply, extra = {}) => {
  const strategy = { input, calendar, advice: await write(good()), plan: [] }
  asked = []
  answer = reply
  return writeBlock({ strategy, block: { fromWeek: 1, toWeek: 4 }, note: '', brandVoice: null, recentPosts: [], ...extra })
}
const isPosts = (prompt) => prompt.includes('Plan these posts')
const slotsIn = (prompt) => [...prompt.matchAll(/^(\d+)\. week/gm)].map((m) => Number(m[1]))
const post = (slot, extra = {}) => ({ slot, title: `Subject ${slot}`, hook: 'h', points: ['p'], closing: 'c', postType: 'carousel', kind: 'faq', needs: 'none', ...extra })

test('every day in the plan gets its post, asking only for the ones that are missing', async () => {
  const block = await planWith((prompt) => (isPosts(prompt) ? slotsIn(prompt).filter((s) => s !== 5 || slotsIn(prompt).length === 1).map((s) => post(s)) : []))
  assert.equal(block.posts.length, calendar.totalPosts)
  assert.deepEqual(asked.filter(isPosts).map(slotsIn).at(-1), [5])
  assert.ok(block.posts.every((p) => p.needs === '' && p.date >= '2027-01-04' && p.date <= '2027-01-31'))
  // Week 1 is the list from the strategy. The others fall back to what is due
  assert.deepEqual(block.weeks[0].tasks.map((t) => t.id), ['first-0', 'first-1', 'first-2'])
  assert.ok(block.weeks.every((w) => w.tasks.length))
  assert.equal(block.weeks[3].tasks.at(-1).date, '2027-01-31')
})

test('the same subject is not used twice, and too few is an error', async () => {
  const block = await planWith((prompt) => (isPosts(prompt) ? slotsIn(prompt).map((s) => post(s, s === 2 ? { title: 'subject 1!' } : {})) : []))
  assert.equal(new Set(block.posts.map((p) => p.title.toLowerCase())).size, block.posts.length)
  await assert.rejects(planWith(() => []), /could not finish the plan/)
})

test('tasks fit in the time, and never repeat the work of making posts', async () => {
  const tasks = [['Open Create Post and write it', 10], ['Call two planners', 20], ['Send the menu', 15], ['Tidy the page', 10]].map(([task, minutes], i) => ({ day: i + 1, task, minutes }))
  const block = await planWith((prompt) => (isPosts(prompt) ? slotsIn(prompt).map((s) => post(s)) : { weeks: [2, 3, 4].map((week) => ({ week, theme: 't', tasks })) }))
  assert.equal(asked.filter((a) => !isPosts(a)).length, 1)
  assert.deepEqual(block.weeks[1].tasks.map((t) => t.task), ['Call two planners', 'Send the menu'])
  assert.equal(block.weeks[1].tasks[0].date, '2027-01-12')
})
