const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

process.env.DEEPSEEK_API_KEY ||= 'test'
const User = require('../../models/User')
const Post = require('../../models/Post')
const PlatformAccount = require('../../models/PlatformAccount')
const keys = require('../socialKeys.service')
const zernio = require('../zernio.service').withKey('sk_secret_key')
const dm = require('../commentDm.service')

// ─── A stand-in Zernio that keeps rules, no network and no database ───

const real = { client: keys.clientFor, adapter: axios.defaults.adapter, account: PlatformAccount.findOne, mark: PlatformAccount.updateOne, post: Post.findOne, user: User.findById }
const ada = { _id: 'ada', socialProfileId: 'prof_ada' }
const input = { formId: 'form_1', keywords: ['Price'], message: 'Cupcakes start at 5,000.', link: '', replies: ['Sent it to you'] }
let requests, rules, account, refusal

const stored = (extra = {}) => ({
  id: 'r_1', kind: 'comment', status: 'active', version: 'v1', stats: { dmsSent: 3, dmsFailed: 1, uniqueClicks: 2 },
  trigger: { profileId: 'prof_ada', accountId: 'acc_ada', filter: { right: { keywords: ['price'], mode: 'word' } } },
  graph: { nodes: [{ id: 'dm', config: { text: 'Hello' } }] }, ...extra,
})

const respond = ({ method, path, body }) => {
  const id = path.split('/')[2]
  if (method === 'get' && path === '/automations') return { data: { data: rules, pagination: {} } }
  if (method === 'get') return { status: rules.some((r) => r.id === id) ? 200 : 404, data: rules.find((r) => r.id === id) || {} }
  if (method === 'post' && path === '/automations') return { status: 201, data: { id: 'r_new', version: 'v1', status: 'active', ...body } }
  return { data: rules.find((r) => r.id === id) || {} }
}

beforeEach(() => {
  requests = []
  rules = []
  refusal = null
  account = { _id: 'row_1', user: 'ada', platform: 'instagram', externalAccountId: 'acc_ada', needsReconnect: false }
  keys.clientFor = async () => zernio
  PlatformAccount.findOne = async () => account
  PlatformAccount.updateOne = async (_, change) => Object.assign(account, change)
  User.findById = () => ({ select: async () => ada })
  Post.findOne = () => ({ select: async () => ({ content: 'New cupcakes', platformPostId: '1790', externalPostId: 'z_1' }) })
  axios.defaults.adapter = async (config) => {
    const request = { method: config.method, path: new URL(config.url).pathname.replace('/v2', ''), key: config.headers['Idempotency-Key'], version: config.headers['If-Match'], body: config.data && JSON.parse(config.data) }
    requests.push(request)
    const { status = 200, data } = (request.method !== 'get' && refusal) || respond(request)
    const response = { status, data, headers: {}, config }
    if (status >= 400) throw Object.assign(new Error('refused'), { response, config })
    return response
  }
})
afterEach(() => {
  axios.defaults.adapter = real.adapter
  keys.clientFor = real.client
  PlatformAccount.findOne = real.account
  PlatformAccount.updateOne = real.mark
  Post.findOne = real.post
  User.findById = real.user
})

const changes = () => requests.filter((r) => r.method !== 'get')
const refuse = (status, code) => { refusal = { status, data: { error: { code, message: 'no' } } } }

// ─── What is sent ───

test('a rule for one post names that post, the keyword as a whole word, and once per person', async () => {
  assert.equal(await dm.create(ada, { ...input, postId: 'post_1', link: 'cakes.ng/prices', linkTitle: 'See prices' }), 'r_new')
  const { body } = changes()[0]
  assert.equal(body.trigger.platformPostId, '1790')
  assert.deepEqual(body.trigger.filter.right, { keywords: ['price'], mode: 'word' })
  assert.deepEqual(body.limits, { repeat: { mode: 'once' } })
  assert.deepEqual(body.graph.nodes[1].config.buttons, [{ type: 'url', title: 'See prices', url: 'https://cakes.ng/prices' }])
})

test('the public answer waits for the message', async () => {
  await dm.create(ada, { ...input, replies: ['Sent', 'Check your messages'] })
  const { graph } = changes()[0].body
  assert.equal(graph.nodes[0].config.publicReplyPolicy, 'after_dm')
  assert.deepEqual(graph.nodes[0].config.variations, ['Check your messages'])
  assert.deepEqual(graph.edges, [{ source: 'dm', target: 'reply', sourceHandle: 'sent' }])
})

test('without a public answer there is no step for it', async () => {
  await dm.create(ada, { ...input, replies: [] })
  const { graph } = changes()[0].body
  assert.deepEqual(graph.nodes.map((n) => n.id), ['dm'])
  assert.deepEqual(graph.edges, [])
})

// ─── Never twice ───

test('pressing the button again after a lost answer asks with the same key', async () => {
  await dm.create(ada, input)
  await dm.create(ada, input)
  assert.equal(changes()[0].key, changes()[1].key)
})

test('a rule that is there already is not made again', async () => {
  rules = [stored({ graph: { nodes: [{ id: 'dm', config: { text: input.message } }] } })]
  assert.equal(await dm.create(ada, { ...input, formId: 'form_2' }), 'r_1')
  assert.equal(changes().length, 0)
})

test('two rules for every post cannot share a keyword', async () => {
  rules = [stored()]
  await assert.rejects(dm.create(ada, input), /already have a rule for "price"/)
  rules = [stored({ status: 'paused' })]
  await dm.create(ada, input)
  rules = [stored(), stored({ id: 'r_2', status: 'paused' })]
  await assert.rejects(dm.setOn(ada, 'r_2', true), /already have a rule/)
})

// ─── Customers stay apart ───

test('a rule of another customer cannot be seen, changed or deleted', async () => {
  rules = [stored({ trigger: { profileId: 'prof_bola', accountId: 'acc_bola' } })]
  await assert.rejects(dm.list(ada), /another customer/)
  for (const act of [() => dm.update(ada, 'r_1', input), () => dm.setOn(ada, 'r_1', false), () => dm.remove(ada, 'r_1'), () => dm.runs(ada, 'r_1')]) {
    await assert.rejects(act(), { statusCode: 404 })
  }
  assert.equal(changes().length, 0)
})

// ─── Saying no ───

test('what was filled in is checked before anything is sent', async () => {
  const wrong = [
    { keywords: [] }, { keywords: ['#'] }, { message: ' ' }, { message: 'a'.repeat(1001) },
    { message: 'a'.repeat(641), link: 'https://cakes.ng' }, { link: 'javascript:alert(1)' }, { link: 'not a link' },
    { link: 'https://cakes.ng', linkTitle: 'a'.repeat(21) }, { replies: ['a'.repeat(301)] },
  ]
  for (const part of wrong) assert.throws(() => dm.readRule({ ...input, ...part }), { statusCode: 400 }, JSON.stringify(part).slice(0, 60))
  assert.deepEqual(dm.readRule({ ...input, keywords: [' #PRICE ', 'price', '"How  Much"'] }).keywords, ['price', 'how much'])
})

test('an edit is made on the version the customer saw', async () => {
  rules = [stored()]
  await dm.update(ada, 'r_1', { ...input, version: 'v0' })
  assert.equal(changes()[0].version, 'v0')
  refuse(409, 'automation_stale')
  await assert.rejects(dm.update(ada, 'r_1', { ...input, version: 'v0' }), { statusCode: 409 })
})

test('a second rule for one post, an ended connection and a full allowance are explained', async () => {
  refuse(409, 'invalid_resource_state')
  await assert.rejects(dm.create(ada, { ...input, postId: 'post_1' }), /already has a rule/)
  refuse(403, 'automation_runs_allowance_exceeded')
  await assert.rejects(dm.create(ada, input), /paused for a short while/)
  refuse(401, 'reconnect_required')
  await assert.rejects(dm.create(ada, input), /Reconnect it in Settings/)
  assert.equal(account.needsReconnect, true)
})

test('no answer at all is not called a refusal', async () => {
  refuse(504, undefined)
  await assert.rejects(dm.create(ada, input), (err) => !err.statusCode && !err.refused)
})

// ─── Ending ───

test('disconnecting removes the rules, and a problem there does not stop it', async () => {
  rules = [stored(), stored({ id: 'r_2' })]
  await dm.removeAll(account, zernio)
  assert.deepEqual(changes().map((r) => `${r.method} ${r.path}`), ['delete /automations/r_1', 'delete /automations/r_2'])
  refuse(403, 'insufficient_permissions')
  await dm.removeAll(account, zernio)
})

test('a suspended customer: what is on goes off, and a failure is said', async () => {
  rules = [stored(), stored({ id: 'r_2', status: 'paused' })]
  assert.equal(await dm.pauseAll('ada'), true)
  assert.deepEqual(changes().map((r) => r.path), ['/automations/r_1/pause'])
  refuse(500, undefined)
  assert.equal(await dm.pauseAll('ada'), false)
})
