/**
 * Messages to leads, sent by hand.
 *
 * PostFlow used to send them itself. On 1 January 2027 Instagram suspended an
 * account soon after one such message. We do not know why, but a customer's account
 * is not ours to gamble with. So PostFlow writes the words, opens the chat and keeps
 * count, and the customer presses Send. No program writes or reads messages.
 *
 * "Copied" counts as sent, because we cannot see Instagram. Counting too early costs
 * nothing, and not counting could write to somebody twice.
 */
const Lead = require('../models/Lead')
const LeadCampaign = require('../models/LeadCampaign')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const health = require('./accountHealth.service')
const firstComment = require('./leadFirstComment.service')
const { recordTouch } = require('./followUp.service')
const { alreadyContacted } = require('./leadIdentity.service')

/** Long enough to come back from Instagram, too short to write to old contacts again */
const UNDO_MS = 24 * 60 * 60_000
/** Instagram takes no longer messages */
const MAX_LENGTH = 1000

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })

const approvedIn = (campaign) => ({ campaign: campaign._id, status: 'approved', optedOut: { $ne: true } })
const readyIn = (campaign) => ({ ...approvedIn(campaign), ...firstComment.readyFilter(campaign) })

/** The limits belong to the Instagram account, so they count over all its campaigns. */
const limitsOf = async (campaign, account) => {
  const siblings = await health.findSiblings('instagram', account.username)
  const allowance = health.dmAllowance(siblings, { useWarmup: campaign.messageSettings?.useWarmup })
  const cap = Math.min(allowance.cap, campaign.messageSettings?.dailyCap ?? allowance.cap)
  return {
    cap, sent: allowance.sent, left: Math.max(0, cap - allowance.sent),
    needsConfirming: health.worstHealth(siblings).health === 'checkpointed',
  }
}

// ─── Who is next ──────────────────────────────────────────────────────────────

const show = (lead) => ({
  _id: lead._id, username: lead.username, fullName: lead.fullName, profileUrl: lead.profileUrl,
  /** Instagram's own short link into a chat. Many profiles have no Message button */
  chatUrl: `https://ig.me/m/${lead.username}`,
  message: lead.approvedMessage || lead.draftMessage,
  isFollowUp: lead.status === 'approved' && lead.touches > 0,
  sentAt: lead.messagedAt,
})

const today = async (userId, campaignId) => {
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: userId, source: { $ne: 'google_maps' } })
  if (!campaign) throw fail('Campaign not found', 404)
  const account = await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: userId, isActive: true })
  const { cap, sent, left } = account ? await limitsOf(campaign, account) : { cap: 0, sent: 0, left: 0 }
  const [approved, ready, people, done] = await Promise.all([
    Lead.countDocuments(approvedIn(campaign)),
    Lead.countDocuments(readyIn(campaign)),
    left ? Lead.find(readyIn(campaign)).sort({ score: -1, _id: 1 }).limit(left) : [],
    Lead.find({ campaign: campaign._id, status: 'messaged', messagedAt: { $gt: new Date(Date.now() - UNDO_MS) } }).sort({ messagedAt: -1 }),
  ])
  return {
    username: account?.username ?? null,
    today: { cap, sent, left },
    people: people.map(show),
    ready,
    /** Approved, but without a comment yet or commented on today */
    notYet: approved - ready,
    sent: done.map(show),
  }
}

// ─── One person ───────────────────────────────────────────────────────────────

/** The same business may be in the list twice. Writing after we phoned them reads as spam. */
const whyNot = async (lead) => {
  const twin = await alreadyContacted(lead)
  if (!twin || String(twin._id) === String(lead._id)) return null
  return `Already contacted ${twin.source === 'google_maps' ? 'by phone' : 'on Instagram'} on `
    + new Date(twin.contactedAt || twin.messagedAt || twin.updatedAt).toDateString()
}

const count = async (lead, by) => {
  await LeadCampaign.updateOne({ _id: lead.campaign }, { $inc: { 'stats.sent': by } })
  await User.updateOne({ _id: lead.user }, { $inc: { 'usage.dmsThisMonth': by } })
}

/** The customer copied the message and is on their way to the chat. */
const copied = async (userId, leadId, text) => {
  const lead = await firstComment.findLead(userId, leadId)
  const account = await firstComment.accountOf(lead)
  const campaign = await LeadCampaign.findById(lead.campaign)
  if (campaign.status === 'paused') throw fail('This campaign is paused. Press Resume first.')
  if (lead.status !== 'approved') throw fail('Approve this message first.')
  const words = String(text || '').trim()
  if (!words) throw fail('Write a message first.')
  if (words.length > MAX_LENGTH) throw fail(`Instagram takes at most ${MAX_LENGTH} characters. Make it shorter.`)

  const { cap, left, needsConfirming } = await limitsOf(campaign, account)
  if (needsConfirming) throw fail('Instagram wants to know it is you. Finish its check first, and send nothing until then.', 409)
  if (!left) throw fail(`This account has sent its ${cap} messages for today. Go on tomorrow, it protects your account.`, 409)

  const reason = await whyNot(lead)
  if (reason) {
    await Lead.updateOne({ _id: lead._id, status: 'approved' }, { status: 'skipped', skipReason: reason })
    throw fail(`${reason}, so we skipped this person.`, 409)
  }

  // All conditions once more in one go: two open pages must not both count
  const { modifiedCount } = await Lead.updateOne({ _id: lead._id, ...readyIn(campaign) }, {
    status: 'messaged', approvedMessage: words, messagedAt: new Date(), skipReason: '',
  })
  if (!modifiedCount) throw fail('This person needs a comment first, or got one today. See "Comment first".', 409)
  await health.recordDm(account)
  await recordTouch(lead._id, { text: words, channel: 'dm' })
  await count(lead, 1)
  return { lead: await Lead.findById(lead._id) }
}

const findOwn = async (userId, leadId) => {
  const lead = await Lead.findOne({ _id: leadId, user: userId, source: 'instagram' })
  if (!lead) throw fail('Lead not found', 404)
  return lead
}

/** Copied, but not sent after all. Back to where it was, and the place for today is free again. */
const undo = async (userId, leadId) => {
  const lead = await findOwn(userId, leadId)
  const last = lead.touchHistory.at(-1)
  if (lead.status !== 'messaged' || !last || Date.now() - last.sentAt > UNDO_MS) throw fail('This can no longer be taken back.')
  const before = lead.touchHistory.at(-2)?.sentAt ?? null
  const { modifiedCount } = await Lead.updateOne({ _id: lead._id, status: 'messaged', touches: lead.touches }, {
    $set: { status: 'approved', touches: lead.touches - 1, lastTouchAt: before, messagedAt: before, nextFollowUpAt: null },
    $pop: { touchHistory: 1 },
  })
  if (modifiedCount) {
    const campaign = await LeadCampaign.findById(lead.campaign)
    const account = campaign && await PlatformAccount.findById(campaign.platformAccountId)
    if (account) await health.takeBackDm(account, last.sentAt)
    await count(lead, -1)
  }
  return { lead: await Lead.findById(lead._id) }
}

/**
 * They answered, and only the customer can see that. Either way no follow-up is
 * written anymore. A no is for good, in every campaign.
 */
const answered = async (userId, leadId, { saidNo = false } = {}) => {
  const lead = await findOwn(userId, leadId)
  if (lead.status === 'opted_out') return { lead }
  if (!saidNo && !lead.touches) throw fail('You have not written to this person yet.')
  const isNew = lead.status !== 'replied'
  lead.nextFollowUpAt = null
  lead.repliedAt ||= new Date()
  if (saidNo) {
    Object.assign(lead, { status: 'opted_out', optedOut: true, skipReason: 'Asked not to be contacted' })
    lead.optedOutAt ||= new Date()
  } else {
    lead.status = 'replied'
  }
  await lead.save()
  if (!saidNo && isNew) await LeadCampaign.updateOne({ _id: lead.campaign }, { $inc: { 'stats.replied': 1 } })
  return { lead }
}

module.exports = { today, copied, undo, answered, MAX_LENGTH }
