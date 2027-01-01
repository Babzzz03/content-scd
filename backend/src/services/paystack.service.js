const axios = require('axios')
const crypto = require('crypto')
const mongoose = require('mongoose')
const User = require('../models/User')
const Subscription = require('../models/Subscription')
const { PLANS } = require('../config/constants')
const { alertOwner } = require('./alert.service')
const { assignAfterPayment } = require('./socialKeys.service')
const logger = require('../utils/logger')

// Overridable so the whole flow can be tested without touching Paystack
const PAYSTACK_BASE = process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co'

/** Days a paid plan stays on after its end date, while a renewal is still being tried. */
const GRACE_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

const http = axios.create({
  baseURL: PAYSTACK_BASE,
  headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
})

// ─── Plans ────────────────────────────────────────────────────────────────────

/**
 * Return available paid plans with their Paystack plan codes.
 * The frontend subscription page calls this to render the pricing table.
 */
const getPlans = () =>
  Object.entries(PLANS)
    .map(([key, p]) => ({
      id: key,
      label: p.label,
      priceMonthly: p.priceMonthly,
      features: {
        postsPerMonth: p.postsPerMonth === -1 ? 'Unlimited' : p.postsPerMonth,
        aiGenerations: p.aiGenerationsPerMonth === -1 ? 'Unlimited' : p.aiGenerationsPerMonth,
        platforms: p.platforms,
        scheduling: p.scheduling,
        brandVoice: p.brandVoice,
      },
      paystackPlanCode: p.paystackPlanCode || null,
    }))

// ─── Initialize transaction ───────────────────────────────────────────────────

/**
 * Creates or retrieves a Paystack customer, then initializes a transaction
 * (one-time or subscription). Returns the checkout authorization_url.
 */
const initializeSubscription = async (user, planId) => {
  const plan = PLANS[planId]
  if (!plan || planId === 'free') throw fail('Invalid plan', 400)
  if (!plan.paystackPlanCode) {
    logger.error('No Paystack plan code configured', { planId })
    throw fail('This plan cannot be bought yet. Please contact support.', 503)
  }

  let customerId = user.paystackCustomerId

  // Create Paystack customer if not yet created
  if (!customerId) {
    const { data } = await http.post('/customer', {
      email: user.email,
      first_name: user.name.split(' ')[0],
      last_name: user.name.split(' ').slice(1).join(' ') || '',
    })
    customerId = data.data.customer_code
    await User.findByIdAndUpdate(user._id, { paystackCustomerId: customerId })
  }

  // Initialize subscription transaction
  const { data } = await http.post('/transaction/initialize', {
    email: user.email,
    plan: plan.paystackPlanCode,
    amount: plan.priceMonthly * 100,  // Paystack uses kobo (NGN cents)
    callback_url: `${process.env.FRONTEND_URL}/subscription/callback`,
    metadata: { userId: user._id.toString(), planId },
  })

  return {
    authorizationUrl: data.data.authorization_url,
    reference: data.data.reference,
    accessCode: data.data.access_code,
  }
}

// ─── Who paid, and for what ───────────────────────────────────────────────────

/** Paystack returns metadata as an object, a JSON string, "", 0 or null. */
const readMetadata = (metadata) => {
  if (metadata && typeof metadata === 'object') return metadata
  try { return JSON.parse(metadata) || {} } catch { return {} }
}

/**
 * Only the first payment is sure to carry our metadata. Renewals are charged by
 * Paystack itself, so those are matched by the customer code saved at checkout.
 */
const findPayer = async (data) => {
  const { userId } = readMetadata(data.metadata)
  if (mongoose.isValidObjectId(userId)) {
    const user = await User.findById(userId)
    if (user) return user
  }
  const code = data.customer?.customer_code
  return code ? User.findOne({ paystackCustomerId: code }) : null
}

const planFromCode = (code) =>
  code ? Object.keys(PLANS).find((id) => PLANS[id].paystackPlanCode === code) : undefined

/**
 * The plan code is what Paystack really billed, so it wins. Without one, the
 * plan we asked for only counts when the amount covers its price.
 */
const paidPlan = (data) => {
  const billed = planFromCode(data.plan?.plan_code || data.plan_object?.plan_code)
  if (billed) return billed
  const { planId } = readMetadata(data.metadata)
  const price = PLANS[planId]?.priceMonthly
  return price && data.currency === 'NGN' && data.amount >= price * 100 ? planId : undefined
}

/** One calendar month on. 31 January becomes the last day of February, not 3 March. */
const addMonth = (date) => {
  const next = new Date(date)
  const day = next.getUTCDate()
  next.setUTCMonth(next.getUTCMonth() + 1)
  if (next.getUTCDate() !== day) next.setUTCDate(0)
  return next
}

/**
 * Turn a successful payment into a month of the plan.
 *
 * Paystack can send one event several times, and the page the customer returns
 * to confirms the same payment too. The end date is counted from when the
 * payment was made, so repeats change nothing, and a payment older than the last
 * one is ignored so a late repeat cannot undo an upgrade.
 */
const applyPayment = async (user, data) => {
  const plan = paidPlan(data)
  if (!plan) {
    logger.warn('Payment does not match any plan', { userId: user._id, reference: data.reference })
    return null
  }
  const paidAt = new Date(data.paid_at || data.paidAt || Date.now())
  const expiresAt = addMonth(paidAt)

  const updated = await User.findOneAndUpdate(
    { _id: user._id, $or: [{ lastPaymentAt: null }, { lastPaymentAt: { $lte: paidAt } }] },
    { plan, subscriptionStatus: 'active', subscriptionExpiresAt: expiresAt, lastPaymentAt: paidAt },
    { new: true }
  )
  if (!updated) {
    logger.info('Older payment ignored, a newer one is already applied', { userId: user._id, reference: data.reference })
    return null
  }
  await Subscription.updateOne(
    { user: user._id, plan, status: { $in: ['active', 'past_due'] } },
    { status: 'active', currentPeriodEnd: expiresAt }
  )
  logger.info('Payment applied', { userId: user._id, plan, expiresAt })
  // Not waited for: Paystack wants its answer, and the hourly check repeats this
  assignAfterPayment(user._id)
  return updated
}

// ─── Confirm a payment when the customer comes back ───────────────────────────

/**
 * The webhook does the same work, but it may arrive late or not at all, so the
 * return page must not depend on it.
 */
const confirmPayment = async (user, reference) => {
  const { data } = await http.get(`/transaction/verify/${encodeURIComponent(reference)}`)
  const payment = data.data

  const payer = await findPayer(payment)
  if (!payer || String(payer._id) !== String(user._id)) throw fail('Payment not found', 404)
  if (payment.status !== 'success') throw fail('This payment was not completed.', 402)

  await applyPayment(user, payment)
  const fresh = await User.findById(user._id)
  return { plan: fresh.plan, subscriptionExpiresAt: fresh.subscriptionExpiresAt }
}

// ─── Webhook handler ──────────────────────────────────────────────────────────

/** Paystack signs the raw body with the account's secret key. */
const isSigned = (rawBody, signature) => {
  const expected = Buffer.from(
    crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(rawBody).digest('hex')
  )
  const given = Buffer.from(String(signature))
  return given.length === expected.length && crypto.timingSafeEqual(given, expected)
}

const processWebhook = async (rawBody, signature) => {
  if (!rawBody || !signature || !isSigned(rawBody, signature)) throw fail('Invalid signature', 401)

  const event = JSON.parse(rawBody)
  logger.info('Paystack webhook', { event: event.event })

  switch (event.event) {
    case 'charge.success':
      await handleChargeSuccess(event.data)
      break
    case 'subscription.create':
      await handleSubscriptionCreate(event.data)
      break
    case 'subscription.not_renew':
      await markSubscription(event.data.subscription_code, 'non-renewing')
      break
    case 'subscription.disable':
      await markSubscription(event.data.subscription_code, 'cancelled')
      break
    case 'invoice.payment_failed':
      await markSubscription(event.data.subscription?.subscription_code, 'past_due')
      break
    default:
      logger.debug('Unhandled Paystack event', { event: event.event })
  }
}

// ─── Private event handlers ───────────────────────────────────────────────────

const handleChargeSuccess = async (data) => {
  const user = await findPayer(data)
  if (!user) {
    logger.error('Payment received but no user matches it', { reference: data.reference })
    alertOwner('Payment received but no user matches it', `Look it up in Paystack: ${data.reference}`)
    return
  }
  await applyPayment(user, data)
}

/** Stop an old subscription, or an upgraded customer is billed for both plans. */
const stopBilling = async (code) => {
  const { data } = await http.get(`/subscription/${encodeURIComponent(code)}`)
  if (['cancelled', 'complete', 'completed', 'non-renewing'].includes(data.data.status)) return
  await http.post('/subscription/disable', { code, token: data.data.email_token })
}

const handleSubscriptionCreate = async (data) => {
  const user = await findPayer(data)
  const plan = planFromCode(data.plan?.plan_code)
  if (!user || !plan) {
    logger.error('Subscription created but not matched', { code: data.subscription_code, user: Boolean(user), plan })
    return
  }

  const startedAt = new Date(data.createdAt || data.created_at || Date.now())
  const code = data.subscription_code
  await Subscription.updateOne(
    { paystackSubscriptionCode: code },
    {
      // Only on the first delivery: a repeat must not revive a cancelled one
      $setOnInsert: {
        user: user._id,
        plan,
        paystackCustomerCode: data.customer?.customer_code,
        paystackPlanCode: data.plan.plan_code,
        status: 'active',
        currentPeriodStart: startedAt,
        currentPeriodEnd: data.next_payment_date ? new Date(data.next_payment_date) : addMonth(startedAt),
      },
    },
    { upsert: true }
  )

  const newest = await Subscription.findOne({ user: user._id }).sort({ currentPeriodStart: -1 })
  await User.updateOne({ _id: user._id }, { paystackSubscriptionCode: newest.paystackSubscriptionCode })

  const older = await Subscription.find({
    user: user._id,
    paystackSubscriptionCode: { $ne: newest.paystackSubscriptionCode },
    status: { $in: ['active', 'past_due'] },
  })
  for (const sub of older) {
    // Marked only once Paystack agrees. If this fails the event is sent again.
    await stopBilling(sub.paystackSubscriptionCode)
    await markSubscription(sub.paystackSubscriptionCode, 'cancelled')
    logger.info('Old subscription stopped after a plan change', { userId: user._id, code: sub.paystackSubscriptionCode })
  }
}

const USER_STATUS = { 'non-renewing': 'cancelled', cancelled: 'cancelled', past_due: 'past_due' }

/**
 * None of these events take the plan away. The customer has paid up to
 * subscriptionExpiresAt, and expirePlans ends the plan after that date.
 */
const markSubscription = async (code, status) => {
  if (!code) return
  const update = status === 'cancelled' ? { status, cancelledAt: new Date() } : { status }
  await Subscription.updateOne({ paystackSubscriptionCode: code }, update)
  // Matched by code, so ending an old subscription leaves the new plan alone
  const { modifiedCount } = await User.updateOne(
    { paystackSubscriptionCode: code },
    { subscriptionStatus: USER_STATUS[status] }
  )
  logger.info('Subscription changed', { code, status, current: modifiedCount > 0 })
}

// ─── Cancel ───────────────────────────────────────────────────────────────────

/** Stops the next payment. The plan itself stays until the paid month is over. */
const cancelSubscription = async (user) => {
  const running = await Subscription.find({ user: user._id, status: { $in: ['active', 'past_due'] } })
  const codes = new Set(running.map((sub) => sub.paystackSubscriptionCode))
  if (user.paystackSubscriptionCode && user.subscriptionStatus !== 'cancelled') codes.add(user.paystackSubscriptionCode)
  if (!codes.size) throw fail('You have no running subscription to cancel.', 404)
  for (const code of codes) {
    // Told to Paystack first: saying "cancelled" while the card is still charged is the one thing to avoid
    try {
      await stopBilling(code)
    } catch (err) {
      logger.error('Could not cancel a subscription', { userId: user._id, code, status: err.response?.status, err: err.message })
      alertOwner('A customer could not cancel', `Paystack answered ${err.response?.status ?? err.code}`)
      throw fail('Paystack did not answer, so your subscription is still running. Please try again in a few minutes.', 502)
    }
    await markSubscription(code, 'non-renewing')
  }
  logger.info('Subscription cancelled by the customer', { userId: user._id })
  return User.findById(user._id)
}

// ─── End plans that ran out ───────────────────────────────────────────────────

/**
 * Plans with no end date were given by hand and are left alone. A cancelled plan
 * ends on its date. Others get a few days, because a failed card is tried again.
 */
const expirePlans = async (now = new Date()) => {
  const { modifiedCount } = await User.updateMany(
    {
      plan: { $ne: 'free' },
      $or: [
        { subscriptionStatus: 'cancelled', subscriptionExpiresAt: { $ne: null, $lte: now } },
        { subscriptionExpiresAt: { $ne: null, $lte: new Date(now - GRACE_DAYS * DAY_MS) } },
      ],
    },
    { plan: 'free', subscriptionStatus: 'inactive', paystackSubscriptionCode: null }
  )
  if (modifiedCount) logger.info(`Ended ${modifiedCount} plan(s) that ran out`)
  return modifiedCount
}

module.exports = { getPlans, initializeSubscription, confirmPayment, processWebhook, cancelSubscription, expirePlans }
