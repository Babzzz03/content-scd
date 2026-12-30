const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('events')

require('../jobSafety')
const { Job } = require('agenda/dist/job')
const { makeRunSafe } = require('../jobSafety')

const down = () => Promise.reject(new Error('connection timed out'))

/** A real Agenda job whose saves give the listed answers in turn, then succeed. */
const makeJob = (work, ...saves) => {
  const agenda = Object.assign(new EventEmitter(), { _definitions: { demo: { fn: work } } })
  const job = new Job({ agenda, name: 'demo', type: 'normal' })
  let count = 0
  const proto = Object.create(Job.prototype)
  proto.save = async () => {
    count++
    const answer = saves.shift()
    return answer ? answer() : job
  }
  Object.setPrototypeOf(job, proto)
  return { job, saves: () => count }
}

test('a job that cannot be claimed is put off without running, and frees its slot', async () => {
  let ran = 0
  const { job } = makeJob(async () => { ran++ }, down)
  assert.equal(await job.run(), job)
  assert.equal(ran, 0)
  assert.equal(await job.run(), job)
  assert.equal(ran, 1)
})

test('finished work is saved again, never done again', async () => {
  let ran = 0
  const { job, saves } = makeJob(async () => { ran++ }, async () => {}, down, down)
  const { run } = require('agenda/dist/job/run')
  await makeRunSafe(run, { retryMs: 1 }).call(job)
  assert.equal(ran, 1)
  assert.equal(saves(), 4)
  assert.equal(job.attrs.lockedAt, null)
})
