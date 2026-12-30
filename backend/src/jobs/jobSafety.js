/**
 * Keeps the job queue alive when the database connection drops.
 *
 * Agenda saves a job before and after running it and does not handle either
 * save failing. A drop of a few seconds then does two things:
 *   - the error has no handler, so Node shuts the whole server down
 *   - even with a global handler, the run never finishes, so its slot is never
 *     freed. "check-scheduled-posts" has one slot, so posts would silently stop
 *
 * So the saves made during a run are wrapped here instead.
 */
const { Job } = require('agenda/dist/job')
const logger = require('../utils/logger')

const FINAL_SAVE_TRIES = 20
const RETRY_MS = 5000

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const makeRunSafe = (run, { retryMs = RETRY_MS } = {}) => function safeRun() {
  const job = this
  const save = job.save
  let calls = 0

  return new Promise((resolve, reject) => {
    const restore = () => { delete job.save }

    job.save = async () => {
      const isFirst = ++calls === 1
      for (let attempt = 1; ; attempt++) {
        try {
          return await save.call(job)
        } catch (err) {
          const details = { name: job.attrs.name, attempt, err: err.message }
          if (isFirst) {
            // Nothing has run yet. Give the slot back and stop here by never
            // answering: the database still lists the job, and it is picked up
            // again once its lock expires.
            logger.warn('Database unreachable, job put off', details)
            restore()
            resolve(job)
            return new Promise(() => {})
          }
          // The work is done and must not be repeated, so only the save is
          if (attempt >= FINAL_SAVE_TRIES) {
            logger.error('Job finished but could not be saved', details)
            return job
          }
          logger.warn('Database unreachable, saving finished job again', details)
          await wait(retryMs)
        }
      }
    }

    run.call(job).then(resolve, reject).finally(restore)
  })
}

Job.prototype.run = makeRunSafe(Job.prototype.run)

module.exports = { makeRunSafe }
