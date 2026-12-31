const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const OutreachComment = require('../../models/OutreachComment')
const Post = require('../../models/Post')
const { DAILY_LIMITS, postKeyOf, cleanPostUrl, guardFor } = require('../outreachComments.service')

const real = { create: OutreachComment.create, count: OutreachComment.countDocuments, exists: Post.exists }
let rows, isOwn
beforeEach(() => {
  rows = new Set()
  isOwn = false
  OutreachComment.create = async ({ postKey }) => {
    if (rows.has(postKey)) throw Object.assign(new Error('duplicate'), { code: 11000 })
    rows.add(postKey)
  }
  OutreachComment.countDocuments = async () => rows.size
  Post.exists = async () => isOwn
})
afterEach(() => {
  Object.assign(OutreachComment, { create: real.create, countDocuments: real.count })
  Post.exists = real.exists
})
const guard = guardFor({ _id: 'acc', user: 'ada', platform: 'instagram' })
const xGuard = guardFor({ _id: 'acc', user: 'ada', platform: 'x' })

test('a post is commented on once, however its address is written', async () => {
  assert.equal(await guard.claim('https://www.instagram.com/p/AbC_1-x/'), true)
  assert.equal(await guard.claim('https://www.instagram.com/ada/p/AbC_1-x/?img_index=2'), false)
  assert.equal(postKeyOf('https://www.instagram.com/reel/Zz9/'), 'Zz9')
  assert.equal(await guard.claim('https://www.instagram.com/explore/'), false)
})

test('a post on X is answered once, whichever link was used', async () => {
  assert.equal(await xGuard.claim('https://x.com/bola/status/123'), true)
  assert.equal(await xGuard.claim('https://x.com/i/status/123?s=20'), false)
})

test('it stops at the daily limit', async () => {
  for (let i = 0; i < DAILY_LIMITS.instagram; i++) assert.equal(await guard.claim(`https://www.instagram.com/p/n${i}/`), true)
  assert.equal(await guard.claim('https://www.instagram.com/p/one-more/'), false)
})

test('X has its own, lower limit, and LinkedIn is never allowed', async () => {
  for (let i = 0; i < DAILY_LIMITS.x; i++) assert.equal(await xGuard.claim(`https://x.com/a/status/${i}`), true)
  assert.equal(await xGuard.claim('https://x.com/a/status/99'), false)
  rows.clear()
  assert.equal(await guardFor({ _id: 'acc', user: 'ada', platform: 'linkedin' }).claim('https://x.com/a/status/1'), false)
})

test('it never comments on our own post', async () => {
  isOwn = true
  assert.equal(await guard.claim('https://www.instagram.com/p/mine/'), false)
})

test('only a real post on that platform is accepted as a link', () => {
  assert.equal(cleanPostUrl('x', ' https://twitter.com/bola/status/123?s=20 '), 'https://x.com/i/status/123')
  assert.equal(cleanPostUrl('instagram', 'https://instagram.com/reel/Zz9/'), 'https://www.instagram.com/p/Zz9/')
  for (const bad of ['https://evil.com/a/status/1', 'https://x.com/bola', 'https://x.com/p/abc', 'hello', 'javascript:alert(1)']) assert.equal(cleanPostUrl('x', bad), null)
})
