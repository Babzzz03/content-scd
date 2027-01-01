const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')

process.env.PAYSTACK_SECRET_KEY = 'sk_test'
process.env.PAYSTACK_STARTER_PLAN_CODE = 'PLN_starter'
process.env.PAYSTACK_PRO_PLAN_CODE = 'PLN_pro'
const User = require('../../models/User')
const Subscription = require('../../models/Subscription')
const keys = require('../socialKeys.service')
let gotKey
// Before paystack.service loads, which takes this function with it
keys.assignAfterPayment = async (id) => { gotKey = id }
const { processWebhook } = require('../paystack.service')

// ─── One customer, no database ───

const real = { findById: User.findById, findOne: User.findOne, findOneAndUpdate: User.findOneAndUpdate, updateOne: User.updateOne, subUpdate: Subscription.updateOne }
const ada = { _id: '64b000000000000000000001', paystackCustomerId: 'CUS_ada' }
let saved
beforeEach(() => {
  saved = gotKey = null
  User.findById = async (id) => (String(id) === ada._id ? ada : null)
  User.findOne = async ({ paystackCustomerId }) => (paystackCustomerId === ada.paystackCustomerId ? ada : null)
  User.findOneAndUpdate = async (_filter, update) => { saved = update; return update }
  User.updateOne = async (_filter, update) => { saved = update; return { modifiedCount: 1 } }
  Subscription.updateOne = async () => ({})
})
afterEach(() => {
  Object.assign(User, { findById: real.findById, findOne: real.findOne, findOneAndUpdate: real.findOneAndUpdate, updateOne: real.updateOne })
  Subscription.updateOne = real.subUpdate
})

const send = (event, data, key = 'sk_test') => {
  const body = Buffer.from(JSON.stringify({ event, data }))
  return processWebhook(body, crypto.createHmac('sha512', key).update(body).digest('hex'))
}
const charge = (extra) => ({
  amount: 500000, currency: 'NGN', paid_at: '2026-01-31T10:00:00.000Z',
  plan: { plan_code: 'PLN_starter' }, customer: { customer_code: 'CUS_ada' }, ...extra,
})

test('an event not signed with our key changes nothing', async () => {
  await assert.rejects(send('charge.success', charge(), 'someone_else'), { statusCode: 401 })
  assert.equal(saved, null)
})

test('a renewal without our metadata still extends the plan', async () => {
  for (const metadata of ['', 0, null, undefined]) {
    saved = null
    await send('charge.success', charge({ metadata }))
    assert.equal(saved.plan, 'starter')
    assert.equal(saved.subscriptionExpiresAt.toISOString(), '2026-02-28T10:00:00.000Z')
  }
})

test('the plan that was billed wins over the plan that was asked for', async () => {
  await send('charge.success', charge({ metadata: { userId: ada._id, planId: 'agency' } }))
  assert.equal(saved.plan, 'starter')
})

test('a payment gives the customer a posting key', async () => {
  await send('charge.success', charge())
  assert.equal(gotKey, ada._id)
})

test('a payment that does not cover the plan gives nothing', async () => {
  await send('charge.success', charge({ plan: {}, amount: 100, metadata: { userId: ada._id, planId: 'pro' } }))
  assert.equal(saved, null)
  assert.equal(gotKey, null)
})

test('cancelling never takes away time already paid for', async () => {
  for (const event of ['subscription.not_renew', 'subscription.disable']) {
    await send(event, { subscription_code: 'SUB_1' })
    assert.deepEqual(saved, { subscriptionStatus: 'cancelled' })
  }
})
