/**
 * Tells the owner by email when the server breaks, so customers are not the ones
 * who find out. Set ALERT_EMAIL to switch it on.
 *
 * It cannot report a server that is completely gone. An outside check on /health
 * does that, see .env.example.
 */
const { inspect } = require('util')
const email = require('./email.service')
const logger = require('../utils/logger')

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS
/** One fault can happen a thousand times. It is still one thing to fix */
const MAX_A_DAY = 15

const lastSent = new Map()
let sentToday = []

/** Addresses and errors can hold passwords and keys. An inbox is no place for those */
const clean = (text) => String(text ?? '')
  .replace(/\/\/[^/@\s]+@/g, '//***@')
  .replace(/(bearer|key|token|secret|password|cookie)(["'\s:=]+)[^\s"',}]+/gi, '$1$2***')
  .replace(/[A-Za-z0-9_-]{32,}/g, '***')
  .slice(0, 1500)

/** Never throws: a failing alert must not make things worse. */
const alertOwner = async (title, err, now = Date.now()) => {
  try {
    if (!process.env.ALERT_EMAIL || !email.isConfigured()) return false
    const message = clean(err?.message || err)
    // Numbers and ids differ each time, the fault does not
    const kind = `${title}|${message.replace(/\d+/g, '#')}`
    sentToday = sentToday.filter((at) => now - at < DAY_MS)
    if (now - (lastSent.get(kind) ?? -Infinity) < HOUR_MS || sentToday.length >= MAX_A_DAY) return false
    lastSent.set(kind, now)
    sentToday.push(now)
    await email.sendEmail({
      to: process.env.ALERT_EMAIL,
      subject: `PostFlow problem: ${title}`,
      lines: [
        title, message, clean(err?.stack?.split('\n').slice(1, 6).join('\n')),
        `${new Date(now).toISOString()} on ${process.env.NODE_ENV || 'development'}. The same problem is reported once an hour at most.`,
      ].filter(Boolean),
    })
    return true
  } catch (failure) {
    logger.warn('Could not send an alert', { title, err: failure.message })
    return false
  }
}

/** After an error nobody caught, the state of the program is unknown. Report, then let the host start it again. */
const watchForCrashes = () => {
  let isEnding = false
  const crash = (title) => async (reason) => {
    // Some libraries throw plain objects, which would be reported as nothing at all
    const err = reason instanceof Error ? reason : new Error(inspect(reason, { depth: 2 }))
    logger.error(title, { err: err?.message, stack: err?.stack })
    if (isEnding) return
    isEnding = true
    await Promise.race([alertOwner(title, err), new Promise((resolve) => setTimeout(resolve, 5000))])
    process.exit(1)
  }
  process.on('uncaughtException', crash('The server crashed'))
  process.on('unhandledRejection', crash('The server crashed on a promise'))
}

module.exports = { alertOwner, watchForCrashes, clean }
