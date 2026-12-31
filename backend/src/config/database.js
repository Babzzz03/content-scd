const mongoose = require('mongoose')
const logger = require('../utils/logger')

const MAX_TRIES = 12
const UNREACHABLE = /ServerSelection|Network|Timeout/
/** Looking up the address needs the internet too, and fails with a plain error */
const LOOKUP_FAILED = ['ETIMEOUT', 'ESERVFAIL', 'ECONNREFUSED', 'EAI_AGAIN']

/**
 * One slow answer from Atlas used to stop the whole server, and nothing started
 * it again. Only an unreachable database is worth waiting for: a wrong password
 * or address will not fix itself, so that still stops at once.
 */
const untilReachable = async (work, { wait = 5000, cleanUp } = {}) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work()
    } catch (err) {
      const isUnreachable = UNREACHABLE.test(err.name) || LOOKUP_FAILED.includes(err.code)
      if (attempt >= MAX_TRIES || !isUnreachable) throw err
      logger.warn(`MongoDB not reachable, trying again (${attempt}/${MAX_TRIES})`, { code: err.code || err.name, err: err.message })
      await cleanUp?.()
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

const connect = async ({ wait } = {}) => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/postflow'
  await untilReachable(() => mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  }), {
    wait,
    cleanUp: () => mongoose.disconnect().catch((e) => logger.warn('MongoDB cleanup failed', { err: e.message })),
  })
  logger.info(`MongoDB connected: ${mongoose.connection.host}`)
}

mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'))
mongoose.connection.on('error', (err) => logger.error('MongoDB error', { err: err.message }))

module.exports = { connect, untilReachable }
