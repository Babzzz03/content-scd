/**
 * A comment before the message.
 *
 * Instagram puts messages from strangers in a hidden folder. Somebody who left a
 * real comment the day before is less of a stranger. PostFlow picks the people and
 * writes the words, and the customer posts them: comments never come from a program.
 * The message may only go out from the next day on.
 */
const Lead = require('../models/Lead')
const LeadCampaign = require('../models/LeadCampaign')
const OutreachComment = require('../models/OutreachComment')
const PlatformAccount = require('../models/PlatformAccount')
const health = require('./accountHealth.service')
const outreach = require('./outreachComments.service')
const { OUTREACH } = require('../config/constants')

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })

const isOn = (campaign) => campaign.source !== 'google_maps' && campaign.messageSettings?.commentFirst !== false

/** Who may get a message now. For every query that looks for somebody to write to. */
const readyFilter = (campaign, now = Date.now()) => (isOn(campaign) ? {
  $or: [
    // A follow-up goes to somebody who knows us already
    { touches: { $gt: 0 } },
    { 'firstComment.skippedAt': { $ne: null } },
    // Never matches null, which is not a date
    { 'firstComment.commentedAt': { $lte: new Date(now - OUTREACH.dm.afterCommentMs) } },
  ],
} : {})

const readyAt = (lead) => new Date(lead.firstComment.commentedAt.getTime() + OUTREACH.dm.afterCommentMs)

/** The post to comment on. Leads found before we kept its address only have the words. */
const postOf = (lead) => {
  const { postUrl, postText } = lead.firstComment || {}
  const newest = String(lead.recentPosts || '').split('\n')[0].replace(/^- /, '')
  return { postUrl: postUrl || null, postText: postText || newest }
}

const keyOf = (lead) => outreach.postKeyOf(postOf(lead).postUrl) || `page-${lead.username}`

// ─── Who is next ──────────────────────────────────────────────────────────────

const PERSON = 'username fullName profileUrl status recentPosts firstComment'

/** As many people as may get a message tomorrow. More comments than that only cost risk. */
const pick = async (campaign, room) => {
  const open = { campaign: campaign._id, optedOut: { $ne: true }, touches: { $not: { $gt: 0 } }, 'firstComment.commentedAt': null, 'firstComment.skippedAt': null }
  const people = []
  for (const filter of [
    // Words that are written stay on the page, whoever gets approved meanwhile
    { status: { $in: ['approved', 'drafted', 'qualified'] }, 'firstComment.writtenAt': { $ne: null } },
    { status: 'approved' },
    { status: { $in: ['drafted', 'qualified'] } },
  ]) {
    if (people.length >= room) break
    people.push(...await Lead.find({ ...open, ...filter, _id: { $nin: people.map((p) => p._id) } })
      .sort({ score: -1, _id: 1 }).limit(room - people.length).select(PERSON))
  }
  return people
}

const show = (lead) => ({
  _id: lead._id, username: lead.username, fullName: lead.fullName, profileUrl: lead.profileUrl,
  ...postOf(lead),
  comment: lead.firstComment?.text || '',
  /** Empty words that were written on purpose: the AI would rather say nothing */
  isWritten: Boolean(lead.firstComment?.writtenAt),
  isApproved: lead.status === 'approved',
})

const today = async (userId, campaignId) => {
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: userId })
  if (!campaign) throw fail('Campaign not found', 404)
  const account = await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: userId })
  if (!isOn(campaign) || !account) return { isOn: false, left: 0, people: [], waiting: [] }

  const commented = await Lead.find({
    campaign: campaign._id, optedOut: { $ne: true }, touches: { $not: { $gt: 0 } },
    status: { $in: ['approved', 'drafted', 'qualified'] }, 'firstComment.commentedAt': { $ne: null }, 'firstComment.skippedAt': null,
  }).sort({ 'firstComment.commentedAt': 1 }).select(PERSON)

  const { cap } = health.dmAllowance(await health.findSiblings('instagram', account.username), { useWarmup: campaign.messageSettings?.useWarmup })
  const perDay = Math.min(cap, campaign.messageSettings?.dailyCap ?? cap)
  const left = await outreach.leftToday(account._id)
  const people = await pick(campaign, Math.max(0, Math.min(perDay - commented.length, left)))
  return { isOn: true, left, people: people.map(show), waiting: commented.map((lead) => ({ ...show(lead), readyAt: readyAt(lead) })) }
}

// ─── One person ───────────────────────────────────────────────────────────────

const findLead = async (userId, leadId) => {
  const lead = await Lead.findOne({ _id: leadId, user: userId, source: 'instagram' })
  if (!lead) throw fail('Lead not found', 404)
  if (lead.optedOut || lead.status === 'opted_out') throw fail('This lead asked not to be contacted')
  if (!lead.isMessageable()) throw fail('This lead has already been contacted')
  return lead
}

const accountOf = async (lead) => {
  const campaign = await LeadCampaign.findById(lead.campaign)
  const account = campaign && await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: lead.user, isActive: true })
  if (!account) throw fail('The Instagram account of this campaign is no longer connected. Connect it in Settings.')
  return account
}

/** Kept, so opening the page again does not ask the AI again. */
const write = async (user, leadId) => {
  const lead = await findLead(user._id, leadId)
  // None of these are posted yet, and they must not sound alike either
  const others = await Lead.find({ campaign: lead.campaign, _id: { $ne: lead._id }, 'firstComment.text': { $gt: '' } })
    .sort({ 'firstComment.writtenAt': -1 }).limit(5).select('firstComment.text').lean()
  const text = await outreach.writeComment(user, { platform: 'instagram', text: postOf(lead).postText }, others.map((o) => o.firstComment.text))
  // Only these two. The comment may have been marked as posted while the AI was writing
  await Lead.updateOne({ _id: lead._id }, { 'firstComment.text': text, 'firstComment.writtenAt': new Date() })
  return show(await Lead.findById(lead._id))
}

/** Counted when the customer copies it, because we cannot see what happens on Instagram. */
const done = async (userId, leadId, text) => {
  const lead = await findLead(userId, leadId)
  if (lead.firstComment?.commentedAt) return { readyAt: readyAt(lead) }
  const account = await accountOf(lead)
  const guard = outreach.guardFor(account)
  const { postUrl } = postOf(lead)
  const key = keyOf(lead)
  const words = String(text || '').trim().slice(0, 2000)
  if (!words) throw fail('Write a comment first.')

  const isOurs = await guard.claim(postUrl || lead.profileUrl, key)
  // Commented under this post before, with "Comment on other people's posts"
  const earlier = !isOurs && await OutreachComment.findOne({ user: userId, platform: 'instagram', postKey: key })
  if (!isOurs && !earlier) throw fail(`You have reached today's limit of ${outreach.DAILY_LIMIT} comments. It protects your account.`, 409)
  if (isOurs) await guard.confirm(postUrl, words, false, key)

  // Pressed twice, the second finds the first one's record. It must not take it over
  await Lead.updateOne({ _id: lead._id, ...(earlier && { 'firstComment.commentedAt': null }) }, {
    'firstComment.text': words,
    'firstComment.commentedAt': earlier ? earlier.createdAt : new Date(),
    // Only what we counted here may be taken back here
    'firstComment.countedAs': isOurs ? key : '',
    'firstComment.skippedAt': null,
  })
  return { readyAt: readyAt(await Lead.findById(lead._id)) }
}

/** The customer wants to write to this person without a comment. */
const skip = async (userId, leadId) => {
  const lead = await findLead(userId, leadId)
  await Lead.updateOne({ _id: lead._id }, { 'firstComment.skippedAt': new Date() })
}

const undo = async (userId, leadId) => {
  const lead = await findLead(userId, leadId)
  const { countedAs } = lead.firstComment || {}
  if (countedAs) await outreach.guardFor(await accountOf(lead)).release(null, countedAs)
  await Lead.updateOne({ _id: lead._id }, { 'firstComment.commentedAt': null, 'firstComment.skippedAt': null, 'firstComment.countedAs': '' })
}

module.exports = { isOn, readyFilter, findLead, accountOf, today, write, done, skip, undo }
