const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
const User = require('../../models/User')
const SocialKey = require('../../models/SocialKey')
const keys = require('../socialKeys.service')

// ─── A stand-in Zernio and a list instead of a database ───

const names = { SocialKey: ['exists', 'find', 'findOne', 'findById', 'create', 'countDocuments', 'updateOne', 'findOneAndUpdate'], User: ['findById', 'find', 'updateOne'] }
const real = { adapter: axios.defaults.adapter, SocialKey: {}, User: {} }
for (const name of names.SocialKey) real.SocialKey[name] = SocialKey[name]
for (const name of names.User) real.User[name] = User[name]

let rows, asked, payers
beforeEach(() => {
  rows = []
  asked = []
  // Which workspace pays for which key
  payers = { key_one_1111: 'work_a', key_two_2222: 'work_a', key_three_3333: 'work_b' }
  axios.defaults.adapter = async (config) => {
    const apiKey = config.headers.Authorization.replace('Bearer ', '')
    asked.push(apiKey)
    const response = { status: payers[apiKey] ? 200 : 401, headers: {}, config, data: config.url.endsWith('/billing') ? { billingAccountId: payers[apiKey], status: {} } : { connectedAccounts: 1 } }
    if (response.status >= 400) throw Object.assign(new Error('refused'), { response, config })
    return response
  }
  SocialKey.exists = async ({ keyHash }) => rows.some((r) => !keyHash || r.keyHash === keyHash)
  SocialKey.find = () => ({ select: async () => [] })
  SocialKey.findOne = ({ billingId }) => ({ select: async () => rows.find((r) => r.billingId === billingId) })
  SocialKey.countDocuments = async () => rows.length
  SocialKey.create = async (row) => { rows.push({ customers: [], ...row }); return row }
  User.find = () => ({ sort: () => ({ select: async () => [] }) })
})
afterEach(() => {
  axios.defaults.adapter = real.adapter
  Object.assign(SocialKey, real.SocialKey)
  Object.assign(User, real.User)
})

test('keys of one workspace share its limit, so the second adds no places', async () => {
  const results = await keys.addKeys('key_one_1111\nkey_two_2222\n\nkey_three_3333')
  assert.deepEqual(results.map((r) => r.isAdded), [true, false, true])
  assert.match(results[1].message, /Same Zernio workspace as "Key 1"/)
})

test('a key is stored encrypted, and no answer repeats it', async () => {
  const results = await keys.addKeys('key_one_1111 key_wrong_9999')
  assert.equal(results[1].isAdded, false)
  assert.equal(JSON.stringify([rows, results]).includes('key_one_1111'), false)
  assert.equal(JSON.stringify(results).includes('key_wrong'), false)
  assert.equal(rows[0].hint, '1111')
})

test('the same key twice is asked about once', async () => {
  await keys.addKeys('key_one_1111, key_one_1111')
  assert.equal(new Set(asked).size, 1)
  assert.equal(asked.length, 2) // who pays, and how much is used
  assert.match((await keys.addKeys('key_one_1111'))[0].message, /here already/)
})

test('a place taken at the same moment by another request is given back', async () => {
  const given = []
  let reads = 0
  // No key at first. By the time we write, the other request has given "first"
  User.findById = () => ({ select: async () => ({ socialKey: reads++ ? 'first' : null }) })
  User.updateOne = async () => ({ matchedCount: 0 })
  SocialKey.findOne = async () => null
  SocialKey.findOneAndUpdate = async () => ({ _id: 'second' })
  SocialKey.updateOne = async (filter, change) => { given.push([filter._id, change.$pull.customers.user]) }
  assert.equal(await keys.assign('ada'), 'first')
  assert.deepEqual(given, [['second', 'ada']])
})
