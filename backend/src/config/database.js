const mongoose = require('mongoose')
const logger = require('../utils/logger')

const MAX_TRIES = 12
const UNREACHABLE = /ServerSelection|Network|Timeout/

/**
 * One slow answer from Atlas used to stop the whole server, and nothing started
 * it again. Only an unreachable database is worth waiting for: a wrong password
 * or address will not fix itself, so that still stops at once.
 */
const connect = async ({ wait = 5000 } = {}) => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/postflow'
  for (let attempt = 1; ; attempt++) {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      })
      break
    } catch (err) {
      if (attempt >= MAX_TRIES || !UNREACHABLE.test(err.name)) throw err
      logger.warn(`MongoDB not reachable, trying again (${attempt}/${MAX_TRIES})`, { code: err.name, err: err.message })
      await mongoose.disconnect().catch((e) => logger.warn('MongoDB cleanup failed', { err: e.message }))
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  logger.info(`MongoDB connected: ${mongoose.connection.host}`)
}

mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'))
mongoose.connection.on('error', (err) => logger.error('MongoDB error', { err: err.message }))

module.exports = { connect }
