const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
process.env.DEEPSEEK_API_KEY ||= 'test'
const LinkCode = require('../../models/LinkCode')
const PlatformAccount = require('../../models/PlatformAccount')
const User = require('../../models/User')
const accountHealth = require('../accountHealth.service')
const { encryptObject, decryptObject } = require('../encryption.service')
const { saveCookie, removeCookie, createLinkCode, linkWithCode } = require('../cookieAccounts.service')

const ada = { _id: '6b0000000000000000000001', plan: 'free', isActive: true }
const COOKIE = 'cookie-value-one', OTHER = 'cookie-value-two'
const restore = []
const swap = (object, name, value) => {
  const real = object[name]
  restore.push(() => { object[name] = real })
  object[name] = value
}
let codes, rows, cleared, user
beforeEach(() => {
  codes = []; rows = []; cleared = []; user = ada
  swap(process.env, 'DISABLE_PLAN_CHECKS', 'false')
  swap(LinkCode, 'create', async (doc) => { codes.push(doc) })
  swap(LinkCode, 'findOneAndDelete', async ({ codeHash, expiresAt }) => {
    const i = codes.findIndex((c) => c.codeHash === codeHash && c.expiresAt > expiresAt.$gt)
    return i < 0 ? null : codes.splice(i, 1)[0]
  })
  swap(User, 'findById', async () => user)
  swap(PlatformAccount, 'distinct', async () => [...new Set(rows.filter((r) => r.isActive).map((r) => r.platform))])
  swap(PlatformAccount, 'find', ({ platform }) => ({ select: async () => rows.filter((r) => r.platform === platform) }))
  swap(PlatformAccount, 'findOne', async ({ _id }) => rows.find((r) => r._id === _id) || null)
  swap(PlatformAccount.prototype, 'save', async function () { rows.push(this) })
  swap(accountHealth, 'findSiblings', async () => [])
  swap(accountHealth, 'clearHealth', async (id) => { cleared.push(String(id)) })
})
afterEach(() => { while (restore.length) restore.pop()() })

const row = (x) => ({
  _id: 'row1', platform: 'instagram', username: 'ada', isActive: true, health: 'active', save: async () => {},
  encryptedCredentials: encryptObject({ cookieName: 'sessionid', cookieValue: COOKIE }), ...x,
})
const stored = (r) => decryptObject(r.encryptedCredentials)

test('a code saves one cookie, once, for the user and platform it was made for', async () => {
  const code = await createLinkCode(ada, 'x')
  assert.ok(!JSON.stringify(codes).includes(code), 'only a hash is stored')
  const account = await linkWithCode({ code, cookie: COOKIE, username: '@ada', platform: 'instagram', user: 'eve' })
  assert.deepEqual([String(account.user), account.platform, account.username], [ada._id, 'x', 'ada'])
  assert.deepEqual(stored(account), { cookieName: 'auth_token', cookieValue: COOKIE })
  await assert.rejects(linkWithCode({ code, cookie: COOKIE, username: 'ada' }), /expired/)
})

test('an old, wrong or odd code is refused', async () => {
  const code = await createLinkCode(ada, 'x')
  codes[0].expiresAt = new Date(Date.now() - 1)
  for (const bad of [code, 'nope', undefined, { $gt: '' }]) {
    await assert.rejects(linkWithCode({ code: bad, cookie: COOKIE, username: 'ada' }), /expired/)
  }
  user = { ...ada, isActive: false }
  await assert.rejects(linkWithCode({ code: await createLinkCode(ada, 'x'), cookie: COOKIE, username: 'ada' }), /expired/)
  assert.equal(rows.length, 0)
})

test('what is not a platform, name or cookie is refused', async () => {
  for (const platform of ['tiktok', 'constructor', undefined]) await assert.rejects(createLinkCode(ada, platform), /platform/)
  for (const username of ['', 'two words', { $ne: 1 }]) await assert.rejects(saveCookie(ada, { platform: 'x', username, cookie: COOKIE }), /username/)
  for (const cookie of ['', 'short', 'auth_token=abcdef; ct0=1', { $ne: 1 }]) await assert.rejects(saveCookie(ada, { platform: 'x', username: 'ada', cookie }), /cookie/)
})

test('the plan limit counts here too', async () => {
  rows = [row()]
  await assert.rejects(saveCookie(ada, { platform: 'x', username: 'ada', cookie: COOKIE }), { statusCode: 403 })
})

test('a cookie of another account never replaces the one in use', async () => {
  rows = [row()]
  await assert.rejects(saveCookie(ada, { platform: 'instagram', username: 'spare', cookie: OTHER }), { statusCode: 409 })
  assert.equal(stored(rows[0]).cookieValue, COOKIE)
  // One that is only signed in has no cookie to protect
  rows[0].encryptedCredentials = null
  await saveCookie(ada, { platform: 'instagram', username: 'spare', cookie: OTHER })
  assert.deepEqual(rows.map((r) => r.username), ['ada', 'spare'])
})

test('only a new cookie lifts a checkpoint', async () => {
  rows = [row({ health: 'checkpointed', sessionFile: 'old.json', isVerified: true })]
  await saveCookie(ada, { platform: 'instagram', username: 'ADA', cookie: COOKIE })
  assert.deepEqual([cleared, rows.length, rows[0].sessionFile, rows[0].isVerified], [[], 1, null, false])
  await saveCookie(ada, { platform: 'instagram', username: 'ada', cookie: OTHER })
  assert.deepEqual(cleared, ['row1'])
})

test('removing the cookie keeps an account that is also signed in', async () => {
  rows = [row({ externalAccountId: 'z1' }), row({ _id: 'row2', externalAccountId: null })]
  await removeCookie(ada._id, 'row1')
  await removeCookie(ada._id, 'row2')
  assert.deepEqual(rows.map((r) => [r.encryptedCredentials, r.isActive]), [[null, true], [null, false]])
  await assert.rejects(removeCookie(ada._id, 'none'), { statusCode: 404 })
})
