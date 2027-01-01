/**
 * LeadGenService
 *
 * Orchestrates the lead pipeline. The automation layer knows how to drive a
 * browser, the scoring layer knows how to judge a profile, DeepSeek knows how
 * to write. This module is what sequences them and owns the database writes.
 *
 * Two entry points, each safe to call from a job:
 *   runDiscovery(campaignId)  → find + enrich + score + save leads
 *   draftForLead(leadId)      → AI qualify + AI draft one lead's DM
 *
 * Sending is done by the customer, by hand. See leadMessages.service.js
 */
const path = require('path')

const Lead            = require('../models/Lead')
const LeadCampaign    = require('../models/LeadCampaign')
const PlatformAccount = require('../models/PlatformAccount')
const User            = require('../models/User')

const { decryptObject } = require('./encryption.service')
const { passesHardFilters, scoreLead, extractContact, detectHasWebsite } = require('./leadScoring.service')
const { expandLeadQueries, qualifyLead, draftLeadDm } = require('./deepseek.service')
const { linkDuplicates } = require('./leadIdentity.service')
const AutomationHub = require('../../automation')
const accountHealth = require('./accountHealth.service')
const { leadsLeft } = require('../utils/planLimits')
const logger = require('../utils/logger')

// ─── Session plumbing ─────────────────────────────────────────────────────────

const sessionsDir = () => path.resolve(process.env.SESSIONS_DIR || './automation/sessions')

/**
 * Load a campaign's sending account and decrypt its cookie.
 * Throws with a user-facing message when the account is missing or unusable.
 */
const loadAccount = async (userId, platformAccountId, { kind = 'discovery' } = {}) => {
  const account = await PlatformAccount.findOne({
    _id: platformAccountId,
    user: userId,
    isActive: true,
  }).select('+encryptedCredentials')

  if (!account) throw new Error('No active Instagram account is connected to this campaign')

  // Anti-flagging gate. Nothing opens a browser without passing this.
  // Siblings are every row for the same Instagram handle across all app users:
  // budgets and checkpoints belong to the real account, not the database row.
  const siblings = await accountHealth.findSiblings(account.platform, account.username)
  const verdict = accountHealth.canRun(account, { kind, siblings })
  if (!verdict.ok) {
    const err = new Error(verdict.reason)
    err.code = 'ACCOUNT_UNAVAILABLE'
    err.retryAfterMs = verdict.retryAfterMs
    throw err
  }

  let cookie
  try {
    cookie = decryptObject(account.encryptedCredentials)
  } catch (err) {
    throw new Error(`Could not decrypt the stored session cookie: ${err.message}`)
  }

  return { account, cookie }
}

/**
 * Run one automation task against a campaign's account, then persist the
 * refreshed session file so the next run reuses it.
 */
const runTask = async (account, cookie, task, extra = {}) => {
  // Count the session before it opens, so a crash still consumes budget and
  // cannot be retried in a tight loop.
  await accountHealth.recordSessionStart(account)

  try {
    const result = await AutomationHub.runTask({
      platform: 'instagram',
      task,
      cookie,
      username: account.username,
      sessionFile: account.sessionFile ? path.resolve(sessionsDir(), account.sessionFile) : null,
      ...extra,
    })

    if (result?.sessionFile) {
      account.sessionFile = path.relative(sessionsDir(), result.sessionFile)
    }
    // Charge the profile budget for what the run actually consumed
    if (result?.stats?.enriched) {
      await accountHealth.recordProfileFetches(account, result.stats.enriched)
    }
    await accountHealth.recordSuccess(account)
    return result
  } catch (err) {
    // Classifies checkpoints, 429s and dead cookies, and applies the cooldown
    await accountHealth.recordFailure(account, err)
    throw err
  }
}

// ─── Progress ─────────────────────────────────────────────────────────────────

/**
 * Build a throttled progress writer for one campaign.
 *
 * Discovery emits progress on every hashtag and every profile, which would be
 * dozens of writes a minute. Throttling to one write every few seconds keeps
 * the UI responsive without turning progress reporting into its own load.
 */
const makeProgressWriter = (campaignId, { minGapMs = 2500 } = {}) => {
  let lastWrite = 0
  let pending = null

  const flush = async () => {
    if (!pending) return
    const snapshot = pending
    pending = null
    lastWrite = Date.now()
    try {
      await LeadCampaign.updateOne(
        { _id: campaignId },
        { $set: { progress: { ...snapshot, updatedAt: new Date() } } }
      )
    } catch (err) {
      logger.debug('progress write failed', { err: err.message })
    }
  }

  const write = async (update) => {
    pending = { phase: 'idle', message: '', current: 0, total: 0, detail: '', ...update }
    if (Date.now() - lastWrite >= minGapMs) await flush()
  }

  // force() bypasses the throttle for terminal states, which must not be lost
  write.force = async (update) => {
    pending = { phase: 'idle', message: '', current: 0, total: 0, detail: '', ...update }
    await flush()
  }
  return write
}

// ─── Shared by the server's robot and the browser extension ───────────────────

/** Leads this user may still add, by campaign target and by plan. */
const leadsWanted = (campaign, user) =>
  Math.min(leadsLeft(user), Math.max(campaign.targetLeadCount - campaign.stats.qualified, 0))

/** AI hashtags are asked for once and kept on the campaign, so repeat runs cost nothing. */
const ensureQueries = async (campaign) => {
  if (campaign.search.generatedQueries?.length) return
  try {
    campaign.search.generatedQueries = await expandLeadQueries({
      niches: campaign.search.niches, locations: campaign.search.locations,
    })
    await campaign.save()
  } catch (err) {
    logger.warn('Query expansion failed, using mechanical tags only', { err: err.message })
  }
}

/** Returns the new lead, or null when this business is already in the list. */
const saveLead = async (campaign, profile) => {
  const { score, reasons } = scoreLead(profile, campaign)
  try {
    const lead = await Lead.create({
      user:     campaign.user,
      campaign: campaign._id,
      source:   'instagram',
      platform: 'instagram',
      externalId: profile.username,
      ...profile,
      contact:      extractContact(profile),
      hasWebsite:   detectHasWebsite(profile),
      score,
      scoreReasons: reasons,
      status: 'enriched',
    })
    // Same-business detection across Instagram and Google Maps
    linkDuplicates(lead._id).catch((err) => logger.warn('Could not link duplicates', { err: err.message }))
    return lead
  } catch (err) {
    // Another campaign found them first
    if (err.code === 11000) return null
    throw err
  }
}

// ─── 1. Discovery ─────────────────────────────────────────────────────────────

/**
 * Find and store new leads for a campaign.
 * Idempotent with respect to leads already in the database: existing usernames
 * are passed to the scraper so it never spends a profile fetch on them.
 */
const runDiscovery = async (campaignId) => {
  const campaign = await LeadCampaign.findById(campaignId)
  if (!campaign) throw new Error(`Campaign ${campaignId} not found`)

  const user = await User.findById(campaign.user)
  if (!user) throw new Error('Campaign owner not found')
  await user.resetUsageIfNeeded()

  const targetCount = leadsWanted(campaign, user)

  campaign.status = 'discovering'
  campaign.lastError = null
  await campaign.save()

  const progress = makeProgressWriter(campaign._id)
  await progress.force({ phase: 'planning', message: 'Preparing search', detail: 'Working out which hashtags to scan' })

  try {
    const { account, cookie } = await loadAccount(campaign.user, campaign.platformAccountId)

    await ensureQueries(campaign)

    const known = await Lead.find({ user: campaign.user, platform: 'instagram' })
      .select('username').lean()

    if (targetCount <= 0) {
      campaign.status = 'ready'
      await campaign.save()
      return { saved: 0, rejected: 0, reason: 'Campaign already has its target number of leads' }
    }

    const result = await runTask(account, cookie, 'discover-leads', {
      niches:           campaign.search.niches,
      locations:        campaign.search.locations,
      extraHashtags:    campaign.search.extraHashtags,
      generatedQueries: campaign.search.generatedQueries,
      filters:          campaign.filters.toObject ? campaign.filters.toObject() : campaign.filters,
      knownUsernames:   known.map((l) => l.username),
      targetCount,
      onProgress: (u) => progress({ ...u, message: u.phase === 'collecting' ? 'Finding accounts' : 'Checking profiles' }),
    })

    // Persist each lead. insertMany would be faster but a single duplicate
    // username would abort the batch, and duplicates are expected here.
    await progress.force({
      phase: 'saving',
      message: 'Saving leads',
      current: 0,
      total: result.leads.length,
      detail: `${result.leads.length} qualified from ${result.stats.enriched} checked`,
    })

    let saved = 0
    for (const profile of result.leads) {
      try {
        if (await saveLead(campaign, profile)) saved++
      } catch (err) {
        logger.warn('runDiscovery: lead save failed', { code: err.code, err: err.message })
      }
    }

    campaign.stats.discovered += result.stats.candidates
    campaign.stats.enriched   += result.stats.enriched
    campaign.stats.qualified  += saved
    campaign.stats.skipped    += result.rejected.length
    campaign.lastDiscoveryAt  = new Date()
    campaign.status = 'ready'
    await campaign.save()

    user.usage.leadsThisMonth += saved
    await user.save()

    await progress.force({
      phase: 'done',
      message: saved ? `${saved} new lead${saved === 1 ? '' : 's'} found` : 'No qualifying leads this run',
      current: saved,
      total: result.stats.enriched,
      detail: `${result.stats.candidates} accounts seen, ${result.stats.enriched} profiles checked, `
            + `${result.rejected.length} filtered out`
            + (result.stats.domFallbacks ? `, ${result.stats.domFallbacks} via fallback` : ''),
    })

    logger.info('runDiscovery: complete', { campaignId, saved, rejected: result.rejected.length })
    return { saved, rejected: result.rejected.length, stats: result.stats, rejections: result.rejected }

  } catch (err) {
    campaign.status = 'error'
    campaign.lastError = err.message
    await campaign.save()
    await progress.force({ phase: 'error', message: 'Discovery stopped', detail: err.message })
    logger.error('runDiscovery: failed', { campaignId, err: err.message })
    throw err
  }
}

// ─── 2. Qualification + drafting ──────────────────────────────────────────────

/**
 * Run the AI passes for one lead: judge fit, then write the DM.
 * A lead judged "unqualified" is skipped rather than drafted, so no AI budget
 * or human review time is spent on it.
 */
const draftForLead = async (leadId) => {
  const lead = await Lead.findById(leadId)
  if (!lead) throw new Error(`Lead ${leadId} not found`)
  if (!lead.isMessageable()) return { skipped: true, reason: 'Lead already contacted or opted out' }

  const campaign = await LeadCampaign.findById(lead.campaign)
  if (!campaign) throw new Error('Lead has no parent campaign')

  const offer = campaign.offer?.toObject ? campaign.offer.toObject() : campaign.offer

  const verdict = await qualifyLead({ lead, offer, icp: campaign.icp })
  lead.aiFit       = verdict.fit
  lead.aiAngle     = verdict.angle
  lead.aiReasoning = verdict.reasoning

  if (verdict.fit === 'unqualified') {
    lead.status = 'skipped'
    lead.skipReason = verdict.reasoning || 'AI judged this lead unqualified'
    await lead.save()
    campaign.stats.skipped += 1
    await campaign.save()
    return { skipped: true, reason: lead.skipReason }
  }

  lead.status = 'qualified'
  await lead.save()

  // Brand voice is optional; drafting works without it
  let brandVoice = null
  try {
    const BrandVoice = require('../models/BrandVoice')
    brandVoice = await BrandVoice.findOne({ user: lead.user, isGenerated: true })
  } catch { /* no brand voice configured */ }

  const draft = await draftLeadDm({ lead, offer, brandVoice, angle: verdict.angle })

  lead.draftMessage = draft.message
  lead.status = 'drafted'
  await lead.save()

  campaign.stats.drafted += 1
  await campaign.save()

  logger.info('draftForLead: drafted', { leadId, fit: verdict.fit, chars: draft.message.length })
  return { skipped: false, fit: verdict.fit, message: draft.message }
}

module.exports = {
  leadsWanted,
  ensureQueries,
  saveLead,
  runDiscovery,
  draftForLead,
}
