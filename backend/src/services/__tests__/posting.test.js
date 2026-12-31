// The automation layer creates its AI client on load
process.env.OPENAI_API_KEY ||= 'test'
process.env.DEEPSEEK_API_KEY ||= 'test'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const http = require('http')

const { resolveMediaUrls } = require('../posting.service')

/** Serve each request with the next handler, repeating the last one. */
const serve = async (t, ...handlers) => {
  let hits = 0
  const server = http.createServer((req, res) => handlers[Math.min(hits++, handlers.length - 1)](req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { url: `http://127.0.0.1:${server.address().port}/flyer.png`, hits: () => hits }
}

const drop = (req) => req.socket.destroy()
const picture = (req, res) => res.end('picture')

test('a dropped connection is tried again', async (t) => {
  const { url, hits } = await serve(t, drop, picture)
  const { localPaths, cleanup } = await resolveMediaUrls([url, '/already/local.png'], { retryDelay: 1 })
  assert.equal(fs.readFileSync(localPaths[0], 'utf8'), 'picture')
  assert.equal(localPaths[1], '/already/local.png')
  assert.equal(hits(), 2)
  cleanup()
  assert.equal(fs.existsSync(localPaths[0]), false)
})

test('an error page is never used as the picture', async (t) => {
  const { url, hits } = await serve(t, (req, res) => { res.statusCode = 404; res.end('not found') })
  await assert.rejects(resolveMediaUrls([url], { retryDelay: 1 }), /Could not download.*404/)
  assert.equal(hits(), 3)
})

// ─── Never post twice ───

const Post = require('../../models/Post')
const PlatformAccount = require('../../models/PlatformAccount')
const AutomationHub = require('../../../automation')
const { publishPost } = require('../posting.service')
const { encryptObject } = require('../encryption.service')

const setup = (t, publish) => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
  const id = '64b000000000000000000001'
  const post = new Post({ user: id, platform: 'x', content: 'hello', status: 'publishing', automationAttempts: 1, platformAccountId: id })
  post.save = async () => post
  const account = { username: 'a', encryptedCredentials: encryptObject({ cookieName: 'a', cookieValue: 'b' }), save: async () => {} }
  t.mock.method(Post, 'findOneAndUpdate', async () => post)
  t.mock.method(PlatformAccount, 'findOne', () => ({ select: async () => account }))
  t.mock.method(AutomationHub, 'publish', publish)
  return { post, account }
}

test('an error before the final click is tried again', async (t) => {
  const { post } = setup(t, async () => { throw new Error('Timeout 20000ms exceeded') })
  await assert.rejects(publishPost(post._id))
  assert.equal(post.status, 'scheduled')
})

test('an error after the final click is never tried again', async (t) => {
  const { post } = setup(t, async (p) => { await p.onSubmit(); throw new Error('not confirmed') })
  await publishPost(post._id)
  assert.equal(post.status, 'failed')
  assert.match(post.automationError, /may already be live/)
})

test('trouble saving the account after posting does not send it again', async (t) => {
  const { post, account } = setup(t, async (p) => { await p.onSubmit(); return { postId: null } })
  account.save = async () => { throw new Error('database away') }
  await publishPost(post._id)
  assert.equal(post.status, 'published')
})

test('a dropped connection while saving a published post is tried again', async (t) => {
  const { post } = setup(t, async () => ({ postId: null }))
  let calls = 0
  post.save = async () => { if (++calls === 1) throw new Error('database away'); return post }
  await publishPost(post._id, { retryDelay: 1 })
  assert.equal(post.status, 'published')
  assert.equal(calls, 2)
})

// ─── After a warning from the platform ───

test('a checkpoint while posting halts the account and is not tried again', async (t) => {
  const { post, account } = setup(t, async () => { throw Object.assign(new Error('X checkpoint: confirm its identity'), { code: 'CHECKPOINT' }) })
  t.mock.method(PlatformAccount, 'find', async () => [])
  await publishPost(post._id)
  assert.equal(post.status, 'failed')
  assert.equal(account.health, 'checkpointed')
})

test('a halted account opens no browser, and a cooling one waits', async (t) => {
  let opened = 0
  const { post, account } = setup(t, async () => { opened++; return {} })
  account.health = 'rate_limited'
  account.cooldownUntil = new Date(Date.now() + 60_000)
  await publishPost(post._id)
  assert.equal(post.status, 'scheduled')
  assert.equal(post.scheduledAt.getTime(), account.cooldownUntil.getTime())
  account.health = 'checkpointed'
  await publishPost(post._id)
  assert.equal(post.status, 'failed')
  assert.equal(opened, 0)
})

test('LinkedIn never turns a reply into a post of our own', async () => {
  const LinkedIn = require('../../../automation/platforms/linkedin/LinkedInAutomation')
  await assert.rejects(new LinkedIn().publish({ postType: 'engage', content: 'Nice' }), /not supported/)
})
