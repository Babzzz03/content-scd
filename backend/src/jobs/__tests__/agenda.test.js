const test = require('node:test')
const assert = require('node:assert/strict')

// ─── Fake Agenda ───
//
// Records what agenda.js registers, so these run without a database.

class FakeAgenda {
  constructor() {
    this.defined = []
    this.repeating = []
    this.listeners = {}
    this.cancelled = []
    FakeAgenda.last = this
  }
  define(name, options) { this.defined.push(name); this.options = { ...this.options, [name]: options } }
  on(event, fn) { this.listeners[event] = fn }
  async every(_interval, name) { this.repeating.push(name) }
  async cancel({ name }) { this.cancelled.push(...name.$in) }
  // The first try finds no database, as in a short outage
  database(_uri, _collection, _options, done) {
    this.connects = (this.connects ?? 0) + 1
    const err = this.connects === 1 && FakeAgenda.outage
    done(err || null)
  }
  async start() { this.isStarted = true }
}

const agendaPath = require.resolve('agenda')
require.cache[agendaPath] = { id: agendaPath, filename: agendaPath, loaded: true, exports: FakeAgenda }

const { initAgenda } = require('../agenda')

const NEEDS_BROWSER = [
  'publish-post', 'discover-leads',
  'send-lead-dm', 'dispatch-dm-queue', 'check-lead-replies',
]

const boot = async (flag) => {
  process.env.ENABLE_BROWSER_JOBS = flag
  await initAgenda()
  return FakeAgenda.last
}

const finish = (agenda, attrs) => {
  let removed = false
  agenda.listeners.complete({ attrs, remove: async () => { removed = true } })
  return removed
}

test('an instance without a browser never registers browser jobs', async () => {
  const agenda = await boot('false')
  for (const name of NEEDS_BROWSER) assert.ok(!agenda.defined.includes(name), name)
  assert.ok(agenda.defined.includes('whatsapp:drain-queue'))
  // Official connections need no browser, so these posts must go out from here
  assert.ok(agenda.defined.includes('publish-direct'))
  for (const name of ['check-scheduled-posts', 'check-direct-posts']) assert.ok(agenda.repeating.includes(name), name)
  assert.ok(agenda.defined.includes('prepare-followups'))
})

test('an instance with a browser registers every job', async () => {
  const agenda = await boot('true')
  for (const name of NEEDS_BROWSER) assert.ok(agenda.defined.includes(name), name)
})

test('every repeating job is one this instance can run', async () => {
  for (const flag of ['true', 'false']) {
    const agenda = await boot(flag)
    for (const name of agenda.repeating) assert.ok(agenda.defined.includes(name), `${name} (${flag})`)
  }
})

test('repeating jobs survive a run, finished one-off jobs are removed', async () => {
  const agenda = await boot('true')
  assert.equal(finish(agenda, { name: 'check-scheduled-posts', repeatInterval: '1 minute', nextRunAt: new Date() }), false)
  assert.equal(finish(agenda, { name: 'publish-post', nextRunAt: null }), true)
})

test('the server only messages leads itself when that is switched on', async () => {
  const LEAD_SWEEPS = ['dispatch-dm-queue', 'check-lead-replies']
  delete process.env.LEADS_ON_SERVER
  const normal = await boot('true')
  for (const name of LEAD_SWEEPS) assert.ok(!normal.repeating.includes(name), name)
  // They repeat from the database, so an older version left them running
  for (const name of [...LEAD_SWEEPS, 'send-lead-dm']) assert.ok(normal.cancelled.includes(name), name)

  process.env.LEADS_ON_SERVER = 'true'
  try {
    const testing = await boot('true')
    for (const name of LEAD_SWEEPS) assert.ok(testing.repeating.includes(name), name)
  } finally {
    delete process.env.LEADS_ON_SERVER
  }
})

test('a wrong password for the queue stops the start instead of hanging or crashing', async () => {
  FakeAgenda.outage = Object.assign(new Error('bad auth'), { name: 'MongoServerError' })
  await assert.rejects(boot('false'), /bad auth/)
  FakeAgenda.outage = null
})

test('a short outage while the queue connects is waited out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  FakeAgenda.outage = Object.assign(new Error('timed out'), { name: 'MongoServerSelectionError' })
  const starting = boot('false')
  while (!FakeAgenda.last.isStarted) {
    await new Promise((resolve) => setImmediate(resolve))
    t.mock.timers.tick(5000)
  }
  const agenda = await starting
  FakeAgenda.outage = null
  assert.equal(agenda.connects, 2)
  assert.ok(agenda.repeating.includes('check-scheduled-posts'))
})

test('our server never comments by itself, not even what was still waiting', async () => {
  const agenda = await boot('true')
  assert.ok(!agenda.defined.includes('engage'))
  assert.ok(agenda.cancelled.includes('engage'))
})

test('a stopped server holds up posts for minutes at most', async () => {
  const { options } = await boot('false')
  for (const name of ['check-scheduled-posts', 'check-direct-posts', 'queue-posts']) assert.ok(options[name].lockLifetime <= 3 * 60_000, name)
})
