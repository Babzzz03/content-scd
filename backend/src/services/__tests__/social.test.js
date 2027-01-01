const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

process.env.DEEPSEEK_API_KEY ||= 'test'
const User = require('../../models/User')
const Post = require('../../models/Post')
const PlatformAccount = require('../../models/PlatformAccount')
const keys = require('../socialKeys.service')
const zernio = require('../zernio.service').withKey('sk_secret_key')
const { publishDirect, checkDirectPosts, answerComment, queuePosts, takeBack, publishJobFor } = require('../social.service')

// ─── A stand-in Zernio, no network and no database ───

const real = { client: keys.clientFor, users: User.distinct, adapter: axios.defaults.adapter, claim: Post.findOneAndUpdate, find: Post.find, update: Post.updateOne, distinct: PlatformAccount.distinct, user: User.findById, account: PlatformAccount.findOne, post: Post.findOne }
let requests, answer
beforeEach(() => {
  requests = []
  keys.clientFor = async () => zernio
  User.distinct = async () => []
  axios.defaults.adapter = async (config) => {
    const request = { method: config.method, path: new URL(config.url).pathname.replace('/v2', ''), key: config.headers['Idempotency-Key'], body: config.data && JSON.parse(config.data) }
    requests.push(request)
    const { status = 200, data } = answer(request)
    const response = { status, data, headers: {}, config }
    if (status >= 400) throw Object.assign(new Error('refused'), { response, config })
    return response
  }
})
afterEach(() => {
  axios.defaults.adapter = real.adapter
  keys.clientFor = real.client
  User.distinct = real.users
  Post.findOneAndUpdate = real.claim
  Post.find = real.find
  Post.updateOne = real.update
  PlatformAccount.distinct = real.distinct
  User.findById = real.user
  PlatformAccount.findOne = real.account
  Post.findOne = real.post
})

const remote = (extra) => ({ id: 'acc_ada', profileId: 'prof_ada', platform: 'instagram', username: 'ada', status: 'connected', ...extra })

/** Ada's post, ready to publish. */
const adaHasPost = () => {
  const post = { _id: 'post_1', user: 'ada', platform: 'instagram', platformAccountId: 'row_1', content: 'Hello', hashtags: ['cake'], mediaUrls: [], save: async () => {} }
  const account = { externalAccountId: 'acc_ada', save: async () => {} }
  // Not with the provider yet, unless a test says so
  Post.findOneAndUpdate = async ({ publishKey }, { $set }) => (publishKey?.$ne === null && !post.publishKey ? null : Object.assign(post, $set))
  User.findById = () => ({ select: async () => ({ socialProfileId: 'prof_ada' }) })
  PlatformAccount.findOne = async () => account
  return { post, account }
}
const sent = () => requests.filter((r) => r.method === 'post' && r.path === '/posts')

// ─── Customers stay apart ───

test('a list holding another customer\'s account is refused whole', async () => {
  answer = () => ({ data: { data: [remote(), remote({ id: 'acc_bola', profileId: 'prof_bola' })] } })
  await assert.rejects(zernio.listAccounts('prof_ada'), /another customer/)
})

test('a sign-in link opened on another profile is refused', async () => {
  answer = () => ({ data: { profileId: 'prof_bola', status: 'pending', authUrl: 'https://example.com' } })
  await assert.rejects(zernio.startConnection({ profileId: 'prof_ada', platform: 'instagram' }), /wrong profile/)
})

test('nothing is sent to an account that belongs to someone else', async () => {
  const { post, account } = adaHasPost()
  answer = () => ({ data: remote({ profileId: 'prof_bola' }) })
  await publishDirect('post_1')
  assert.equal(sent().length, 0)
  assert.equal(post.status, 'failed')
  assert.equal(account.needsReconnect, true)
})

// ─── Publishing ───

test('a post is sent once, with the key saved on it', async () => {
  const { post } = adaHasPost()
  answer = ({ method }) => ({ data: method === 'get' ? remote() : { id: 'z_1' } })
  await publishDirect('post_1')
  assert.equal(sent().length, 1)
  assert.ok(post.publishKey)
  assert.equal(sent()[0].key, post.publishKey)
  assert.equal(sent()[0].body.content, 'Hello\n\n#cake')
  assert.equal(post.externalPostId, 'z_1')
})

test('no clear answer leaves the post waiting, never failed', async () => {
  const { post } = adaHasPost()
  answer = ({ method }) => (method === 'get' ? { data: remote() } : { status: 502 })
  await publishDirect('post_1')
  assert.equal(post.status, 'publishing')
  assert.ok(post.submittedAt)
})

test('without a key nothing is sent, and a post that may be out is not called failed', async () => {
  const { post } = adaHasPost()
  keys.clientFor = async () => null
  answer = () => ({ data: {} })
  await publishDirect('post_1')
  assert.deepEqual([requests.length, post.status], [0, 'failed'])
  assert.match(post.automationError, /Reconnect it in Settings/)

  Object.assign(post, { status: 'publishing', externalPostId: 'z_1', claimedAt: new Date() })
  Post.find = () => ({ sort: () => ({ limit: async () => [post] }) })
  await checkDirectPosts()
  assert.match(post.automationError, /may already be live/)
})

test('a draft is never published', async () => {
  answer = () => ({ data: { id: 'z_2' } })
  await zernio.createPost({ key: 'k', accountId: 'acc_ada', platform: 'instagram', text: 'Hi', isDraft: true })
  assert.equal(requests[0].body.isDraft, true)
  assert.equal('publishNow' in requests[0].body, false)
})

test('an error never carries our key', async () => {
  answer = () => ({ status: 402, data: { error: { code: 'payment_required', message: 'Pay', details: { nextAction: 'x' } } } })
  await assert.rejects(zernio.getAccount('acc_ada'), (err) => {
    assert.equal(err.code, 'payment_required')
    assert.equal(err.refused, true)
    assert.equal(require('util').inspect(err, { depth: 9 }).includes('sk_secret_key'), false)
    return true
  })
})

// ─── Ahead of time ───

const DAY = 24 * 60 * 60_000
const remotePost = (status, target = 'pending') => ({ id: 'z_1', status, platforms: [{ status: target }] })

/** Ada's post for tomorrow. */
const adaHasPlan = (extra) => {
  const { post } = adaHasPost()
  Object.assign(post, { status: 'scheduled', publishKey: null, externalPostId: null, queuedFor: null, scheduledAt: new Date(Date.now() + DAY), markModified: () => {}, ...extra })
  PlatformAccount.distinct = async () => ['row_1']
  Post.find = () => ({ sort: () => ({ limit: async () => [post] }) })
  Post.findOneAndUpdate = async (_filter, { $set }) => Object.assign(post, $set)
  Post.updateOne = async (_filter, { $set }) => { Object.assign(post, $set); return { matchedCount: 1 } }
  return post
}

test('a scheduled post is given ahead with its exact time, and stays scheduled', async () => {
  const post = adaHasPlan()
  answer = ({ method }) => ({ data: method === 'get' ? remote() : { id: 'z_1' } })
  await queuePosts()
  assert.equal(sent()[0].body.scheduledFor, post.scheduledAt.toISOString())
  assert.equal('publishNow' in sent()[0].body, false)
  assert.deepEqual([post.status, post.externalPostId], ['scheduled', 'z_1'])
  // A second sender, such as a browser, would post it twice
  assert.equal(await publishJobFor(post), 'publish-direct')
})

test('a post given ahead is not sent again when it is due', async () => {
  const post = adaHasPlan({ publishKey: 'k', externalPostId: 'z_1' })
  answer = () => ({ data: { id: 'z_2' } })
  await publishDirect('post_1')
  assert.equal(requests.length, 0)
  assert.deepEqual([post.status, post.publishKey, post.externalPostId], ['publishing', 'k', 'z_1'])
})

test('a refusal keeps the post, no answer keeps the key', async () => {
  const refused = adaHasPlan()
  answer = ({ method }) => (method === 'get' ? { data: remote() } : { status: 402, data: { error: { code: 'payment_required' } } })
  await queuePosts()
  assert.deepEqual([refused.status, refused.publishKey], ['scheduled', null])

  const unanswered = adaHasPlan()
  answer = ({ method }) => (method === 'get' ? { data: remote() } : { status: 502 })
  await queuePosts()
  assert.ok(unanswered.publishKey)
  assert.equal(unanswered.status, 'scheduled')
})

test('taking a post back removes it there first', async () => {
  const post = adaHasPlan({ publishKey: 'k', externalPostId: 'z_1', queuedFor: new Date(Date.now() + DAY) })
  answer = () => ({ data: remotePost('scheduled') })
  await takeBack(post)
  assert.deepEqual(requests.map((r) => r.method), ['get', 'delete'])
  assert.equal(post.publishKey, null)
})

test('a post that may still go out is never called stopped', async () => {
  const given = (extra) => adaHasPlan({ publishKey: 'k', externalPostId: 'z_1', queuedFor: new Date(Date.now() + DAY), ...extra })
  answer = () => ({ data: remotePost('publishing', 'processing') })
  await assert.rejects(takeBack(given()), { statusCode: 409 })
  answer = () => ({ status: 503 })
  await assert.rejects(takeBack(given()), { statusCode: 503 })
  answer = () => ({ data: remotePost('scheduled') })
  const post = given({ queuedFor: new Date(Date.now() + 60_000) })
  await assert.rejects(takeBack(post), { statusCode: 409 })
  assert.equal(post.publishKey, 'k')
  assert.equal(requests.some((r) => r.method === 'delete'), false)
})

// ─── Answering comments ───

const adaHasComment = (replies = []) => {
  Post.findOne = async ({ user }) => (user === 'ada' ? { _id: 'post_1', user: 'ada', platform: 'instagram', platformAccountId: 'row_1', externalPostId: 'z_1' } : null)
  PlatformAccount.findOne = async () => ({ externalAccountId: 'acc_ada' })
  answer = ({ method }) => (method === 'get'
    ? { data: { data: [{ id: 'acc_ada:p:c1', message: 'how much', from: { username: 'tunde' }, replies }] } }
    : { data: { id: 'r1' } })
}
const answered = () => requests.filter((r) => r.path.endsWith('/replies'))
const say = (user, commentId, text = 'Free to start') => answerComment({ _id: user }, { postId: 'post_1', commentId, text })

test('the same answer sent twice uses one key, so it is posted once', async () => {
  adaHasComment()
  await say('ada', 'acc_ada:p:c1')
  await say('ada', 'acc_ada:p:c1')
  assert.equal(new Set(answered().map((r) => r.key)).size, 1)
  assert.equal(answered()[0].body.text, 'Free to start')
})

test('nobody can answer as another customer', async () => {
  adaHasComment()
  await assert.rejects(say('ada', 'acc_bola:p:c9'), { statusCode: 404 })
  await assert.rejects(say('bola', 'acc_ada:p:c1'), { statusCode: 404 })
  assert.equal(answered().length, 0)
})

test('a comment we answered already is not answered again', async () => {
  adaHasComment([{ id: 'r0', message: 'Free', from: { isOwner: true } }])
  await assert.rejects(say('ada', 'acc_ada:p:c1'), { statusCode: 409 })
  assert.equal(answered().length, 0)
})
