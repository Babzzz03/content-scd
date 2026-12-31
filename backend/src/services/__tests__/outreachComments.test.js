const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
process.env.DEEPSEEK_API_KEY ||= 'test'
const OutreachComment = require('../../models/OutreachComment')
const Post = require('../../models/Post')
const { DAILY_LIMIT, postKeyOf, guardFor } = require('../outreachComments.service')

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

test('a post is commented on once, however its address is written', async () => {
  assert.equal(await guard.claim('https://www.instagram.com/p/AbC_1-x/'), true)
  assert.equal(await guard.claim('https://www.instagram.com/ada/p/AbC_1-x/?img_index=2'), false)
  assert.equal(postKeyOf('https://www.instagram.com/reel/Zz9/'), 'Zz9')
  assert.equal(await guard.claim('https://www.instagram.com/explore/'), false)
})

test('it stops at the daily limit', async () => {
  for (let i = 0; i < DAILY_LIMIT; i++) assert.equal(await guard.claim(`https://www.instagram.com/p/n${i}/`), true)
  assert.equal(await guard.claim('https://www.instagram.com/p/one-more/'), false)
})

test('it never comments on our own post', async () => {
  isOwn = true
  assert.equal(await guard.claim('https://www.instagram.com/p/mine/'), false)
})

test('X posts are recognised by their number', () => {
  assert.equal(postKeyOf('https://x.com/ada/status/123?s=20', 'x'), '123')
  assert.equal(postKeyOf('https://x.com/ada', 'x'), null)
  assert.equal(postKeyOf('https://x.com/p/status/9', 'x'), '9')
})
