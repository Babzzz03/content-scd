const { test, afterEach } = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY ||= 'test'
const Post = require('../../models/Post')
const PlatformAccount = require('../../models/PlatformAccount')
const { whyNot, startHandover, setHandover } = require('../handover.service')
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
  assert.match(whyNot(plan({ threadParts: ['a', 'b'] })), /threads/)
  assert.match(whyNot(plan({ scheduledAt: new Date(Date.now() + 60_000) })), /too soon/)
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
  assert.deepEqual([job.text, job.username, post.handover], ['Hello\n\n#cake', 'ada', 'unclear'])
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
  await assert.rejects(setHandover('ada', 'p1', 'published'), { statusCode: 400 })
  await assert.rejects(setHandover('ada', 'p1', 'toString'), { statusCode: 400 })
})
