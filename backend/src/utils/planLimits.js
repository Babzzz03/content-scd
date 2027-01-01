const { PLANS } = require('../config/constants')

/**
 * Leads this user may still add this month, by plan. Throws when there are none left.
 * Instagram and Google Maps share one count, and both ask here, so the switch for
 * testing cannot work in one place and be forgotten in the other.
 */
const leadsLeft = (user) => {
  if (process.env.DISABLE_PLAN_CHECKS === 'true') return Infinity
  const plan = PLANS[user.plan]
  const limit = plan?.leadsPerMonth ?? 0
  if (limit === -1) return Infinity
  const left = limit - user.usage.leadsThisMonth
  if (left > 0) return left
  const message = limit
    ? `You have used all ${limit} leads of this month. They start again next month, or upgrade for more.`
    : `Finding leads is not part of the ${plan?.label ?? 'current'} plan. Upgrade to Pro to use it.`
  throw Object.assign(new Error(message), { statusCode: 403 })
}

module.exports = { leadsLeft }
