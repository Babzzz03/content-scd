const { test, afterEach } = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY ||= 'test'
const Post = require('../../models/Post')
const PlatformAccount = require('../../models/PlatformAccount')
const { whyNot, isTooSoon, startHandover, setHandover } = require('../handover.service')
const { takeBack } = require('../social.service')

const HOUR = 60 * 60_000
const real = { claim: Post.findOneAndUpdate, one: Post.findOne, account: PlatformAccount.findOne }
afterEach(() => {
  Post.findOneAndUpdate = real.claim
  Post.findOne = real.one
  PlatformAccount.findOne = real.account
})

const plan = (extra) => ({
  _id: 'p1', user: 'ada', platform: 'x', content: 'Hello', hashtags: ['cake'], mediaUrls: [], threadParts: [],
  postType: 'single', status: 'scheduled', scheduledAt: new Date(Date.now() + 24 * HOUR), handover: null, ...extra,
})

// ─── What can be handed over ───

test('only posts the platform can really schedule are offered', () => {
  assert.equal(whyNot(plan()), null)
  assert.equal(whyNot(plan({ platform: 'linkedin' })), null)
  assert.match(whyNot(plan({ platform: 'instagram' })), /no scheduler/)
  assert.equal(whyNot(plan({ postType: 'thread', threadParts: ['a', 'b'] })), null)
  assert.match(whyNot(plan({ platform: 'linkedin', postType: 'thread', threadParts: ['a', 'b'] })), /threads/)
  assert.match(whyNot(plan({ scheduledAt: new Date(Date.now() + 60_000) })), /at least 6 minutes/)
  assert.match(whyNot(plan({ platform: 'linkedin', scheduledAt: new Date(Date.now() + 100 * 24 * HOUR) })), /further ahead/)
  assert.match(whyNot(plan({ platform: 'linkedin', mediaUrls: ['https://res.cloudinary.com/a/video/upload/b.mp4'] })), /videos/)
})

// ─── Never twice ───

test('the text is given out once, and counts as unclear from then on', async () => {
  const post = plan()
  Post.findOne = async () => post
  PlatformAccount.findOne = async () => ({ username: 'ada' })
  Post.findOneAndUpdate = async (filter, { $set }) => (post.handover === filter.handover ? Object.assign(post, $set) : null)
  const job = await startHandover('ada', 'p1')
  assert.deepEqual([job.parts, job.username, post.handover], [[{ text: 'Hello\n\n#cake', mediaUrls: [] }], 'ada', 'unclear'])
  // For an extension from before threads
  assert.equal(job.text, 'Hello\n\n#cake')
  await assert.rejects(startHandover('ada', 'p1'), { statusCode: 409 })
})

test('a post from an official connection is left alone', async () => {
  Post.findOne = async () => plan({ platform: 'linkedin' })
  let asked
  PlatformAccount.findOne = async (filter) => { asked = filter; return null }
  await assert.rejects(startHandover('ada', 'p1'), { statusCode: 409 })
  assert.equal(asked.externalAccountId, null)
})

test('a post the platform may hold cannot be changed or sent from here', async () => {
  for (const handover of ['held', 'unclear']) {
    Post.findOneAndUpdate = async () => plan({ handover })
    await assert.rejects(takeBack(plan()), (err) => err.statusCode === 409 && /removed from X first/.test(err.message))
  }
})

test('an unknown answer is refused', async () => {
  await assert.rejects(setHandover('ada', 'p1', { state: 'published' }), { statusCode: 400 })
  await assert.rejects(setHandover('ada', 'p1', { state: 'toString' }), { statusCode: 400 })
  // Not being published, so it cannot have been posted either
  Post.findOne = async () => null
  await assert.rejects(setHandover('ada', 'p1', { state: 'posted' }), { statusCode: 400 })
})

// ─── Threads, and posting at once ───

const ready = (post) => {
  Post.findOne = async () => post
  PlatformAccount.findOne = async () => ({ username: 'ada' })
  Post.findOneAndUpdate = async (filter, { $set }) =>
    (post.handover === filter.handover && [filter.status?.$in ?? filter.status].flat().includes(post.status) ? Object.assign(post, $set) : null)
}

test('every part of a thread is given out, with the right pictures', async () => {
  const thread = (mediaUrls) => plan({ postType: 'thread', threadParts: ['one', 'two', 'three'], mediaUrls })
  ready(thread(['a', 'b', 'c']))
  const each = await startHandover('ada', 'p1')
  assert.deepEqual(each.parts.map((p) => [p.text, ...p.mediaUrls]), [['one', 'a'], ['two', 'b'], ['three', 'c']])
  // An extension from before threads must refuse, not send the first part alone
  assert.equal('text' in each, false)
  ready(thread(['a', 'b']))
  assert.deepEqual((await startHandover('ada', 'p1')).parts.map((p) => p.mediaUrls), [['a', 'b'], [], []])
})

test('posting at once has no time, and is given out once', async () => {
  const post = plan({ status: 'failed' })
  ready(post)
  const job = await startHandover('ada', 'p1', { isNow: true })
  assert.deepEqual([job.at, post.status, post.handover], [null, 'publishing', 'unclear'])
  assert.equal('text' in job, false)
  await assert.rejects(startHandover('ada', 'p1', { isNow: true }), { statusCode: 409 })
  ready(plan({ platform: 'linkedin' }))
  await assert.rejects(startHandover('ada', 'p1', { isNow: true }), { statusCode: 409 })
})

test('how posting ended is kept, and a made-up address is not', async () => {
  const end = async (answer) => {
    const post = plan({ status: 'publishing', handover: 'unclear' })
    Post.findOne = async () => post
    Post.findOneAndUpdate = async (_filter, { $set }) => Object.assign(post, $set)
    return setHandover('ada', 'p1', answer)
  }
  const posted = await end({ state: 'posted', url: 'https://x.com/ada/status/12' })
  assert.deepEqual([posted.status, posted.postUrl, posted.platformPostId, posted.handover], ['published', 'https://x.com/ada/status/12', '12', null])
  assert.equal((await end({ state: 'posted', url: 'https://evil.example/status/12' })).postUrl, null)
  const unclear = await end({ state: 'unclear' })
  assert.ok(unclear.status === 'failed' && unclear.submittedAt && /Check X first/.test(unclear.automationError))
  const failed = await end({ state: 'none', problem: 'You are not signed in.' })
  assert.ok(failed.status === 'failed' && !failed.submittedAt && failed.automationError === 'You are not signed in.')
  await assert.rejects(end({ state: 'held' }), { statusCode: 400 })
})

test('a time that X cannot take over is refused at once', () => {
  assert.equal(isTooSoon('x', new Date(Date.now() + 2 * 60_000)), true)
  assert.equal(isTooSoon('x', new Date(Date.now() + HOUR)), false)
  // Posting at once has no time. LinkedIn can still go out from the server
  assert.equal(isTooSoon('x', undefined), false)
  assert.equal(isTooSoon('linkedin', new Date()), false)
})
