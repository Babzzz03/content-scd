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
    FakeAgenda.last = this
  }
  define(name) { this.defined.push(name) }
  on(event, fn) { this.listeners[event] = fn }
  async every(_interval, name) { this.repeating.push(name) }
  async start() {}
}

const agendaPath = require.resolve('agenda')
require.cache[agendaPath] = { id: agendaPath, filename: agendaPath, loaded: true, exports: FakeAgenda }

const { initAgenda } = require('../agenda')

const NEEDS_BROWSER = [
  'publish-post', 'engage', 'discover-leads',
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
