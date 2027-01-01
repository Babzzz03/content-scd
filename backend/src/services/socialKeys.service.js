/**
 * The keys of the posting provider, and which customer posts through which one.
 *
 * A customer stays on one key: their connected accounts live in its workspace, and
 * another key cannot see them. Moving somebody means connecting again.
 *
 * Each customer takes two places, one for Instagram and one for LinkedIn, even
 * when only one is used. Otherwise a customer could pay and then find no room for
 * the second account.
 */
const crypto = require('crypto')
const provider = require('./zernio.service')
const SocialKey = require('../models/SocialKey')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const { PLANS } = require('../config/constants')
const { encrypt, decrypt } = require('./encryption.service')
const { alertOwner } = require('./alert.service')
const logger = require('../utils/logger')

const PLACES_EACH = 2
const MAX_AT_ONCE = 20

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })
const hashOf = (key) => crypto.createHash('sha256').update(key).digest('hex')
const isDuplicate = (err) => err.code === 11000

const openKey = async (id) => {
  const row = id && await SocialKey.findById(id).select('+encryptedKey')
  return row ? provider.withKey(decrypt(row.encryptedKey)) : null
}

/** The provider, speaking for this customer. Null when they have no key. */
const clientFor = async (userId) => openKey((await User.findById(userId).select('socialKey'))?.socialKey)

/** Official connections cost us money, so they come with a paid plan. */
const isEntitled = (user) =>
  process.env.DISABLE_PLAN_CHECKS === 'true' || (PLANS[user.plan]?.priceMonthly ?? 0) > 0

const hasKeys = async () => Boolean(await SocialKey.exists({}))

// ─── Giving out places ────────────────────────────────────────────────────────

const HAS_ROOM = { $lte: [{ $multiply: [{ $add: [{ $size: '$customers' }, 1] }, PLACES_EACH] }, '$capacity'] }

/**
 * Gives a customer a key with room, the oldest first, and returns its id. Null
 * when everything is full. Calling it again changes nothing.
 */
const assign = async (userId, { keyId = null, isPinned = false } = {}) => {
  const user = await User.findById(userId).select('socialKey')
  if (!user) return null
  if (user.socialKey) return user.socialKey

  // We may have stopped between taking the place and telling the customer's record
  const key = await SocialKey.findOne({ 'customers.user': userId })
    || await SocialKey.findOneAndUpdate(
      { ...(keyId ? { _id: keyId } : { isPaused: false, problem: null }), 'customers.user': { $ne: userId }, $expr: HAS_ROOM },
      { $push: { customers: { user: userId, isPinned } } },
      { sort: { createdAt: 1 }, new: true }
    )
  if (!key) return null

  // The old profile belongs to another key. Connecting makes a new one
  const { matchedCount } = await User.updateOne({ _id: userId, socialKey: null }, { socialKey: key._id, socialProfileId: null })
  if (matchedCount) {
    logger.info('Customer got a posting key', { userId, keyId: key._id })
    return key._id
  }
  // Two requests at once. The other one won, so this place is given back
  const current = (await User.findById(userId).select('socialKey'))?.socialKey
  if (String(current) !== String(key._id)) await SocialKey.updateOne({ _id: key._id }, { $pull: { customers: { user: userId } } })
  return current ?? null
}

/** After this the customer has no key. Their accounts must be disconnected first. */
const unassign = async (userId) => {
  await User.updateOne({ _id: userId }, { socialKey: null, socialProfileId: null })
  await SocialKey.updateMany({ 'customers.user': userId }, { $pull: { customers: { user: userId } } })
}

const isPinned = async (userId) =>
  Boolean(await SocialKey.exists({ customers: { $elemMatch: { user: userId, isPinned: true } } }))

const waiting = () => User.find({ plan: { $ne: 'free' }, isActive: true, socialKey: null, role: { $ne: 'superadmin' } })
  .sort({ lastPaymentAt: 1 }).select('_id name email plan')

/** Paying customers without a key, the longest waiting first. Returns how many are still waiting. */
const assignWaiting = async () => {
  if (!(await hasKeys())) return 0
  const users = await waiting()
  for (const [i, user] of users.entries()) {
    if (await assign(user._id)) continue
    const left = users.length - i
    alertOwner('Paying customers are waiting for a Zernio key', `${left} waiting. Add a key or raise the places of one, on the admin page.`)
    return left
  }
  return 0
}

/** Right after a payment. A full pool is our problem and must never stop the payment. */
const assignAfterPayment = async (userId) => {
  try {
    if (await hasKeys() && !(await assign(userId))) await assignWaiting()
  } catch (err) {
    logger.error('Could not give a paying customer a key, trying again within the hour', { userId, err: err.message })
  }
}

// ─── Is a key still good? ─────────────────────────────────────────────────────

const PROBLEMS = {
  refused: 'Zernio no longer accepts this key. It may have been deleted there.',
  suspended: 'Zernio has suspended this workspace.',
}

/** Throws what to tell the admin, never the key. */
const describe = async (apiKey) => {
  try {
    return await provider.withKey(apiKey).describe()
  } catch (err) {
    if (err.httpStatus === 401) throw Object.assign(fail('Zernio does not know this key. Copy it again.', 400), { isRefused: true })
    if (err.httpStatus === 403) throw fail('This key is not allowed to read billing. Create one with full access.', 400)
    logger.warn('Zernio key could not be checked', { code: err.code, status: err.httpStatus, err: err.message })
    throw fail('Zernio did not answer. Please try again in a moment.', 502)
  }
}

const check = async (id) => {
  const key = await SocialKey.findById(id).select('+encryptedKey')
  if (!key) throw fail('Key not found', 404)
  const hadProblem = Boolean(key.problem)
  try {
    const { billingId, connected, isSuspended } = await describe(decrypt(key.encryptedKey))
    Object.assign(key, { connected, problem: isSuspended ? PROBLEMS.suspended : null, billingId: key.billingId ?? billingId })
  } catch (err) {
    // No answer says nothing about the key
    if (!err.isRefused) throw err
    key.problem = PROBLEMS.refused
  }
  key.checkedAt = new Date()
  try {
    await key.save()
  } catch (err) {
    if (!isDuplicate(err)) throw err
    throw fail(`"${key.label}" belongs to the same Zernio workspace as another key here. Remove one of them.`, 409)
  }
  if (key.problem && !hadProblem) alertOwner(`A Zernio key stopped working: ${key.label}`, `${key.problem} ${key.customers.length} customer(s) post through it.`)
  return key
}

const checkAll = async () => {
  for (const { _id } of await SocialKey.find().select('_id')) {
    await check(_id).catch((err) => logger.warn('Zernio key not checked', { keyId: _id, err: err.message }))
  }
}

// ─── Adding and changing ──────────────────────────────────────────────────────

const addOne = async (apiKey, { capacity, label }) => {
  const keyHash = hashOf(apiKey)
  if (await SocialKey.exists({ keyHash })) throw fail('This key is here already.', 409)
  const { billingId, connected, isSuspended } = await describe(apiKey)
  if (isSuspended) throw fail(PROBLEMS.suspended, 400)
  const twin = await SocialKey.findOne({ billingId }).select('label')
  if (twin) throw fail(`Same Zernio workspace as "${twin.label}". Keys of one workspace share its limit, so this one adds no places.`, 409)
  try {
    return await SocialKey.create({
      label, capacity, keyHash, billingId, connected,
      hint: apiKey.slice(-4), encryptedKey: encrypt(apiKey), checkedAt: new Date(),
    })
  } catch (err) {
    if (isDuplicate(err)) throw fail('This key is here already.', 409)
    throw err
  }
}

/** Several at once, one on each line. Every line gets its own answer. */
const addKeys = async (text, { capacity = PLACES_EACH } = {}) => {
  const lines = [...new Set(String(text ?? '').split(/[\s,]+/).filter(Boolean))]
  if (!lines.length) throw fail('Paste at least one key.', 400)
  if (lines.length > MAX_AT_ONCE) throw fail(`Add ${MAX_AT_ONCE} keys at a time at most.`, 400)
  // Without knowing whose the old ones are, a second key of the same workspace would slip in
  for (const { _id } of await SocialKey.find({ billingId: null }).select('_id')) await check(_id)

  const results = []
  for (const apiKey of lines) {
    const hint = apiKey.slice(-4)
    try {
      const key = await addOne(apiKey, { capacity, label: `Key ${(await SocialKey.countDocuments()) + 1}` })
      results.push({ hint, isAdded: true, message: `Added as "${key.label}"` })
    } catch (err) {
      if (!err.statusCode) throw err
      results.push({ hint, isAdded: false, message: err.message })
    }
  }
  if (results.some((r) => r.isAdded)) await assignWaiting()
  return results
}

const update = async (id, { label, capacity, isPaused }) => {
  const key = await SocialKey.findById(id)
  if (!key) throw fail('Key not found', 404)
  if (label !== undefined) key.label = label
  if (isPaused !== undefined) key.isPaused = isPaused
  if (capacity !== undefined) {
    const taken = key.customers.length * PLACES_EACH
    if (capacity < taken) throw fail(`${taken} places are taken by customers. Move somebody first.`, 409)
    key.capacity = capacity
  }
  await key.save()
  await assignWaiting()
  return key
}

/** A new key for the same workspace, for example after the old one leaked. */
const replaceKey = async (id, apiKey) => {
  const key = await SocialKey.findById(id)
  if (!key) throw fail('Key not found', 404)
  const { billingId, connected } = await describe(apiKey)
  if (key.billingId && key.billingId !== billingId) {
    throw fail('This key belongs to another Zernio workspace. The accounts of these customers are in the old one, so nothing was changed.', 409)
  }
  Object.assign(key, { encryptedKey: encrypt(apiKey), keyHash: hashOf(apiKey), hint: apiKey.slice(-4), billingId, connected, problem: null, checkedAt: new Date() })
  try {
    await key.save()
  } catch (err) {
    if (isDuplicate(err)) throw fail('This key is here already.', 409)
    throw err
  }
  return key
}

const remove = async (id) => {
  // Empty or not is part of the same step, or somebody could be given it in between
  const gone = await SocialKey.findOneAndDelete({ _id: id, customers: { $size: 0 } })
  if (gone) return gone
  if (await SocialKey.exists({ _id: id })) throw fail('Customers still post through this key. Take it from them first.', 409)
  throw fail('Key not found', 404)
}

// ─── Start ────────────────────────────────────────────────────────────────────

/**
 * Before there were several keys, one in the settings file served everybody. It
 * becomes the first of the list, with the customers that are connected through it.
 */
const adoptEnvKey = async () => {
  const apiKey = process.env.ZERNIO_API_KEY
  if (apiKey && !(await hasKeys())) {
    const ids = await PlatformAccount.distinct('user', { isActive: true, externalAccountId: { $type: 'string' } })
    const users = await User.find({ _id: { $in: ids }, socialProfileId: { $ne: null }, socialKey: null }).select('_id')
    try {
      await SocialKey.create({
        label: 'Main key', keyHash: hashOf(apiKey), hint: apiKey.slice(-4), encryptedKey: encrypt(apiKey),
        capacity: Math.max(PLACES_EACH, users.length * PLACES_EACH),
        customers: users.map(({ _id }) => ({ user: _id, isPinned: true })),
      })
      logger.info('The Zernio key of the settings file is now managed on the admin page', { customers: users.length })
    } catch (err) {
      // Another instance starting at the same moment did it
      if (!isDuplicate(err)) throw err
    }
  }
  // Places taken by customers whose own record does not know it yet
  for (const key of await SocialKey.find({ 'customers.0': { $exists: true } })) {
    await User.updateMany({ _id: { $in: key.customers.map((c) => c.user) }, socialKey: null }, { socialKey: key._id })
  }
}

module.exports = {
  PLACES_EACH, clientFor, isEntitled, hasKeys, assign, unassign, isPinned, waiting, assignWaiting, assignAfterPayment,
  check, checkAll, addKeys, update, replaceKey, remove, adoptEnvKey,
}
