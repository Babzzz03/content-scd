const paystackService = require('../services/paystack.service')
const { ok, error: apiError } = require('../utils/apiResponse')
const logger = require('../utils/logger')

const getPlans = async (req, res) => {
  const plans = paystackService.getPlans()
  ok(res, { plans })
}

const initializeCheckout = async (req, res) => {
  const { planId } = req.body
  const result = await paystackService.initializeSubscription(req.user, planId)
  ok(res, result, 'Checkout initialized')
}

const verifyPayment = async (req, res) => {
  const { reference } = req.params
  const result = await paystackService.confirmPayment(req.user, reference)
  ok(res, result)
}

const getCurrentSubscription = async (req, res) => {
  const Subscription = require('../models/Subscription')
  const sub = await Subscription.findOne({ user: req.user._id, status: 'active' })
  ok(res, {
    plan: req.user.plan,
    subscriptionStatus: req.user.subscriptionStatus,
    subscriptionExpiresAt: req.user.subscriptionExpiresAt,
    subscription: sub || null,
  })
}

const cancelSubscription = async (req, res) => {
  const user = await paystackService.cancelSubscription(req.user)
  ok(res, { plan: user.plan, subscriptionStatus: user.subscriptionStatus, subscriptionExpiresAt: user.subscriptionExpiresAt }, 'Subscription cancelled')
}

/**
 * Paystack webhook. Paystack sends an event again until it gets a 200, so a
 * failure on our side must not be answered with one.
 */
const handleWebhook = async (req, res) => {
  try {
    await paystackService.processWebhook(req.rawBody, req.headers['x-paystack-signature'])
    res.sendStatus(200)
  } catch (err) {
    logger.error('Paystack webhook failed', { err: err.message, code: err.code })
    apiError(res, err.statusCode ? err.message : 'Could not process the event', err.statusCode || 500)
  }
}

module.exports = { getPlans, initializeCheckout, verifyPayment, getCurrentSubscription, cancelSubscription, handleWebhook }
