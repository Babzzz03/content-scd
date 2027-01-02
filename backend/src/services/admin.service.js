/**
 * What the super admin page can see and do.
 *
 * It never shows a cookie, a key, a password or the text of a customer's post.
 * Everything that changes something is written down in AdminAction.
 */
const { Types } = require('mongoose')
const User = require('../models/User')
const Post = require('../models/Post')
const Lead = require('../models/Lead')
const LeadRun = require('../models/LeadRun')
const SocialKey = require('../models/SocialKey')
const AdminAction = require('../models/AdminAction')
const Subscription = require('../models/Subscription')
const PlatformAccount = require('../models/PlatformAccount')
const { PLANS } = require('../config/constants')
const keys = require('./socialKeys.service')
const social = require('./social.service')
const commentDm = require('./commentDm.service')
const authService = require('./auth.service')
const email = require('./email.service')
const leadRobot = require('./leadRobot.service')
const paystack = require('./paystack.service')
const { PLATFORM_LABELS, markFailed } = require('./posting.service')
const logger = require('../utils/logger')

const DAY_MS = 24 * 60 * 60_000
const PAGE_SIZE = 25

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS)
const CUSTOMERS = { role: { $ne: 'superadmin' } }
/** In a month they paid for. A plan given by hand ends at some other date, or never, and brings in nothing */
const paying = () => ({
  plan: { $ne: 'free' }, subscriptionExpiresAt: { $gt: new Date() },
  $expr: { $and: [{ $ne: ['$lastPaymentAt', null] }, { $lte: ['$subscriptionExpiresAt', { $add: ['$lastPaymentAt', 32 * DAY_MS] }] }] },
})

const note = (admin, action, { user = null, subject = '', detail = '' } = {}) =>
  AdminAction.create({ admin: admin._id, action, user: user?._id ?? null, subject: subject || user?.email || '', detail })

/** Admins are left alone here, so nobody can lock out another one, or themselves. */
const findCustomer = async (id) => {
  const user = await User.findOne({ _id: id, ...CUSTOMERS })
  if (!user) throw fail('Customer not found', 404)
  return user
}

// ─── Overview ─────────────────────────────────────────────────────────────────

const countBy = async (Model, match, field) =>
  Object.fromEntries((await Model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }])).map((r) => [r._id, r.n]))

/** What is not set up yet, in words that say what stops working without it. */
const missingSetup = async () => [
  !process.env.DEEPSEEK_API_KEY && 'AI writing is off: DEEPSEEK_API_KEY is missing.',
  !email.isConfigured() && 'No emails go out, so customers cannot reset a password: BREVO_API_KEY and EMAIL_FROM are missing.',
  !process.env.PAYSTACK_SECRET_KEY && 'Nobody can pay: PAYSTACK_SECRET_KEY is missing.',
  process.env.PAYSTACK_SECRET_KEY && ['starter', 'pro', 'agency'].some((id) => !PLANS[id].paystackPlanCode) && 'Some plans cannot be bought: their Paystack plan codes are missing.',
  !process.env.ALERT_EMAIL && 'You get no email when something breaks: ALERT_EMAIL is missing.',
  !(await keys.hasKeys()) && 'Customers cannot connect Instagram or LinkedIn by signing in: there is no Zernio key.',
  process.env.DISABLE_PLAN_CHECKS === 'true' && 'Plan limits are switched off: DISABLE_PLAN_CHECKS is on. Everybody can use everything.',
].filter(Boolean)

const overview = async () => {
  const [plans, newThisMonth, suspended, payers, posts, waitingPosts, pool, waiting, leads, setup] = await Promise.all([
    countBy(User, CUSTOMERS, 'plan'),
    User.countDocuments({ ...CUSTOMERS, createdAt: { $gt: daysAgo(30) } }),
    User.countDocuments({ ...CUSTOMERS, isActive: false }),
    countBy(User, { ...CUSTOMERS, ...paying() }, 'plan'),
    countBy(Post, { status: { $in: ['published', 'failed'] }, updatedAt: { $gt: daysAgo(7) } }, 'status'),
    Post.countDocuments({ status: 'scheduled' }),
    SocialKey.find().select('capacity customers isPaused problem'),
    keys.waiting(),
    Lead.countDocuments({ createdAt: { $gt: daysAgo(7) } }),
    missingSetup(),
  ])
  return {
    customers: { total: Object.values(plans).reduce((a, b) => a + b, 0), byPlan: plans, newThisMonth, suspended },
    revenue: {
      paying: Object.values(payers).reduce((a, b) => a + b, 0),
      monthly: Object.entries(payers).reduce((sum, [plan, n]) => sum + n * (PLANS[plan]?.priceMonthly ?? 0), 0),
    },
    posts: { published: posts.published ?? 0, failed: posts.failed ?? 0, scheduled: waitingPosts },
    leadsThisWeek: leads,
    keys: {
      total: pool.length,
      places: pool.reduce((n, k) => n + k.capacity, 0),
      taken: pool.reduce((n, k) => n + k.customers.length * keys.PLACES_EACH, 0),
      withProblem: pool.filter((k) => k.problem).length,
      waiting: waiting.length,
    },
    setup,
  }
}

// ─── Customers ────────────────────────────────────────────────────────────────

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const LIST_FIELDS = 'name email plan subscriptionStatus subscriptionExpiresAt lastPaymentAt lastLoginAt isActive socialKey createdAt'

const listCustomers = async ({ search = '', plan, status, page = 1 }) => {
  const filter = { ...CUSTOMERS }
  if (search) filter.$or = ['name', 'email'].map((field) => ({ [field]: { $regex: escapeRegex(search), $options: 'i' } }))
  if (status === 'suspended') filter.isActive = false
  if (status === 'paying') Object.assign(filter, paying())
  if (status === 'waiting') Object.assign(filter, { plan: { $ne: 'free' }, isActive: true, socialKey: null })
  if (plan) filter.plan = plan

  const [users, total] = await Promise.all([
    User.find(filter).select(LIST_FIELDS).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    User.countDocuments(filter),
  ])
  return { customers: users, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) }
}

const getCustomer = async (id) => {
  const user = await findCustomer(id)
  const [accounts, posts, leads, key, history] = await Promise.all([
    PlatformAccount.find({ user: user._id, isActive: true }).select('+encryptedCredentials platform username externalAccountId needsReconnect health healthReason').lean(),
    countBy(Post, { user: new Types.ObjectId(user._id) }, 'status'),
    Lead.countDocuments({ user: user._id }),
    user.socialKey && SocialKey.findById(user.socialKey).select('label hint customers').lean(),
    AdminAction.find({ user: user._id }).sort({ createdAt: -1 }).limit(10).populate('admin', 'name').lean(),
  ])
  const { name, email: address, avatarUrl, plan, usage, subscriptionStatus, subscriptionExpiresAt, lastPaymentAt, lastLoginAt, isActive, createdAt } = user
  const { label, postsPerMonth, aiGenerationsPerMonth, leadsPerMonth } = PLANS[plan]
  return {
    customer: {
      _id: user._id, name, email: address, avatarUrl, plan, usage, subscriptionStatus, subscriptionExpiresAt, lastPaymentAt, lastLoginAt, isActive, createdAt,
      limits: { label, posts: postsPerMonth, ai: aiGenerationsPerMonth, leads: leadsPerMonth },
      paysByCard: await hasRunningSubscription(user),
    },
    accounts: accounts.map(({ _id, platform, username, externalAccountId, encryptedCredentials, needsReconnect, health, healthReason }) => ({
      _id, platform, username, needsReconnect, health, healthReason, isDirect: Boolean(externalAccountId), hasCookie: Boolean(encryptedCredentials),
    })),
    posts, leads,
    key: key && { _id: key._id, label: key.label, hint: key.hint, isPinned: Boolean(key.customers.find((c) => String(c.user) === String(user._id))?.isPinned) },
    history,
  }
}

const hasRunningSubscription = async (user) =>
  Boolean(user.paystackSubscriptionCode && ['active', 'past_due'].includes(user.subscriptionStatus))
  || Boolean(await Subscription.exists({ user: user._id, status: { $in: ['active', 'past_due'] } }))

/** A plan given by hand. Without an end date it stays until somebody changes it. */
const changePlan = async (admin, id, { plan, endsAt = null }) => {
  const user = await findCustomer(id)
  if (await hasRunningSubscription(user)) {
    // The next payment would set the old plan again, and "free" would still be charged
    throw fail('This customer pays by card through Paystack. Cancel the subscription first.', 409)
  }
  const isFree = plan === 'free'
  const before = PLANS[user.plan].label
  Object.assign(user, {
    plan,
    subscriptionStatus: isFree ? 'inactive' : 'active',
    subscriptionExpiresAt: isFree ? null : endsAt,
    paystackSubscriptionCode: null,
  })
  await user.save()
  const until = !isFree && endsAt ? `, until ${endsAt.toISOString().slice(0, 10)}` : ''
  await note(admin, 'Plan changed', { user, detail: `${before} to ${PLANS[plan].label}${until}` })
  await social.sweepKeys().catch((err) => logger.warn('Keys not updated after a plan change', { err: err.message }))
}

const cancelSubscription = async (admin, id) => {
  const user = await findCustomer(id)
  await paystack.cancelSubscription(user)
  await note(admin, 'Subscription cancelled', { user, detail: 'No further payments. The plan stays until the paid month is over.' })
}

const resetUsage = async (admin, id) => {
  const user = await findCustomer(id)
  const { postsThisMonth, aiGenerationsThisMonth, leadsThisMonth } = user.usage
  Object.assign(user.usage, { postsThisMonth: 0, aiGenerationsThisMonth: 0, leadsThisMonth: 0, dmsThisMonth: 0, usageResetAt: new Date() })
  await user.save()
  await note(admin, 'Monthly use set to zero', { user, detail: `Was ${postsThisMonth} posts, ${aiGenerationsThisMonth} AI texts, ${leadsThisMonth} leads` })
}

const sendPasswordReset = async (admin, id) => {
  const user = await findCustomer(id)
  if (!email.isConfigured()) throw fail('Email is not set up yet, so no link can be sent. Add BREVO_API_KEY and EMAIL_FROM first.', 409)
  if (!user.isActive) throw fail('This customer is suspended and cannot sign in.', 409)
  await authService.requestReset(user.email)
  await note(admin, 'Password link sent', { user })
}

// ─── Suspend ──────────────────────────────────────────────────────────────────

/**
 * Signs them out and stops what runs for them. Scheduled posts are kept, but taken
 * back from Zernio. Returns how many could not be stopped, which must be said.
 */
const suspend = async (admin, id, reason) => {
  const user = await findCustomer(id)
  if (!user.isActive) throw fail('This customer is suspended already.', 409)
  // First of all, so no job gives a post away again while we take them back
  await User.updateOne({ _id: user._id }, { isActive: false, refreshTokenHash: null })

  for (const run of await LeadRun.find({ user: user._id, status: 'running' }).select('_id')) {
    await leadRobot.stop(user._id, run._id, 'This PostFlow account is suspended.')
  }
  let unstopped = await Post.countDocuments({ user: user._id, $or: [{ status: 'publishing' }, { status: 'scheduled', handover: { $ne: null } }] })
  for (const post of await Post.find({ user: user._id, status: 'scheduled', handover: null, publishKey: { $ne: null } })) {
    try {
      await social.takeBack(post)
      await post.save()
    } catch (err) {
      unstopped += 1
      logger.warn('A post of a suspended customer could not be stopped', { postId: post._id, err: err.message })
    }
  }
  const isQuiet = await commentDm.pauseAll(user._id)
  await note(admin, 'Suspended', { user, detail: [reason, unstopped && `${unstopped} post(s) could not be stopped`, !isQuiet && 'Comment to DM is not stopped yet, tried again every hour'].filter(Boolean).join('. ') })
  return { unstopped, isQuiet }
}

const reactivate = async (admin, id) => {
  const user = await findCustomer(id)
  if (user.isActive) throw fail('This customer is not suspended.', 409)
  // Otherwise everything that was due in the meantime would go out at once. Before
  // the account is on again, because the posting job looks every minute
  const overdue = await Post.find({ user: user._id, status: 'scheduled', handover: null, scheduledAt: { $lte: new Date() } })
  for (const post of overdue) {
    await markFailed(post, `Your account was paused when this was due, so it did not go out on ${PLATFORM_LABELS[post.platform]}. Choose a new time to send it.`)
  }
  user.isActive = true
  await user.save()
  await note(admin, 'Reactivated', { user, detail: overdue.length ? `${overdue.length} missed post(s) need a new time` : '' })
  return { missed: overdue.length }
}

// ─── Keys ─────────────────────────────────────────────────────────────────────

const toPublicKey = (key, people) => ({
  _id: key._id, label: key.label, hint: key.hint, capacity: key.capacity, isPaused: key.isPaused,
  connected: key.connected, problem: key.problem, checkedAt: key.checkedAt, createdAt: key.createdAt,
  taken: key.customers.length * keys.PLACES_EACH,
  customers: key.customers.map((c) => ({ ...people.get(String(c.user)), isPinned: c.isPinned, since: c.since })).filter((c) => c._id),
})

const listKeys = async () => {
  const [rows, waiting] = await Promise.all([SocialKey.find().sort({ createdAt: 1 }).lean(), keys.waiting()])
  const people = new Map((await User.find({ _id: { $in: rows.flatMap((k) => k.customers.map((c) => c.user)) } }).select('name email plan isActive').lean()).map((u) => [String(u._id), u]))
  return { keys: rows.map((key) => toPublicKey(key, people)), waiting, placesEach: keys.PLACES_EACH }
}

const addKeys = async (admin, { text, capacity }) => {
  const results = await keys.addKeys(text, { capacity })
  for (const r of results.filter((x) => x.isAdded)) await note(admin, 'Zernio key added', { subject: `Key ending in ${r.hint}`, detail: `${capacity} places` })
  return results
}

const updateKey = async (admin, id, changes) => {
  const key = await keys.update(id, changes)
  const said = [
    changes.label !== undefined && 'renamed',
    changes.capacity !== undefined && `${changes.capacity} places`,
    changes.isPaused !== undefined && (changes.isPaused ? 'takes no new customers' : 'takes new customers'),
  ].filter(Boolean).join(', ')
  await note(admin, 'Zernio key changed', { subject: key.label, detail: said })
}

const replaceKey = async (admin, id, apiKey) => {
  const key = await keys.replaceKey(id, apiKey)
  await note(admin, 'Zernio key replaced', { subject: key.label, detail: `Now ends in ${key.hint}` })
}

const removeKey = async (admin, id) => {
  const key = await keys.remove(id)
  await note(admin, 'Zernio key removed', { subject: key.label })
}

const giveKey = async (admin, id, keyId) => {
  const user = await findCustomer(id)
  if (user.socialKey) throw fail('This customer has a key already. Take it back first.', 409)
  const given = await keys.assign(user._id, { keyId, isPinned: true })
  if (!given) throw fail('There is no free place. Add a key or raise the places of one.', 409)
  const key = await SocialKey.findById(given).select('label')
  await note(admin, 'Zernio key given', { user, detail: key?.label })
}

const takeKey = async (admin, id, { isForced }) => {
  const user = await findCustomer(id)
  if (!user.socialKey) throw fail('This customer has no key.', 409)
  const result = await social.releaseKey(user._id, { isForced })
  await note(admin, 'Zernio key taken back', {
    user, detail: [`${result.disconnected} account(s) disconnected`, result.unsure && `${result.unsure} post(s) may still go out`].filter(Boolean).join(', '),
  })
  return result
}

// ─── Problems and history ─────────────────────────────────────────────────────

const problems = async () => {
  const who = { path: 'user', select: 'name email' }
  const [posts, accounts] = await Promise.all([
    Post.find({ status: 'failed', updatedAt: { $gt: daysAgo(14) } }).sort({ updatedAt: -1 }).limit(100)
      .select('user platform automationError updatedAt scheduledAt').populate(who).lean(),
    PlatformAccount.find({ isActive: true, $or: [{ needsReconnect: true }, { health: { $ne: 'active' } }] }).sort({ updatedAt: -1 }).limit(100)
      .select('user platform username needsReconnect health healthReason updatedAt').populate(who).lean(),
  ])
  return { posts, accounts }
}

const history = async ({ page = 1 }) => {
  const [actions, total] = await Promise.all([
    AdminAction.find().sort({ createdAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).populate('admin', 'name').lean(),
    AdminAction.estimatedDocumentCount(),
  ])
  return { actions, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) }
}

module.exports = {
  overview, listCustomers, getCustomer, changePlan, cancelSubscription, resetUsage, sendPasswordReset, suspend, reactivate,
  listKeys, addKeys, updateKey, replaceKey, removeKey, giveKey, takeKey, problems, history,
}
