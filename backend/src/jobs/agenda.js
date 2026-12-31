const path = require('path')
const Agenda = require('agenda')
const { leadsOnServer } = require('../config/constants')
const { untilReachable } = require('../config/database')
const { alertOwner } = require('../services/alert.service')
const logger = require('../utils/logger')
require('./jobSafety')

/**
 * Browser jobs launch real Chromium through Playwright and need 400 to 600 MB.
 * Everything else is HTTP or an AI call and runs in tens of MB.
 *
 * A small hosted instance (Railway free is 512 MB) can run the light jobs
 * around the clock, which is what makes WhatsApp sending and follow-up drafting
 * work while your laptop is closed. It must never run the browser jobs, or it
 * gets OOM killed mid-scrape.
 *
 * Agenda only claims jobs it has a definition for, so an instance without a
 * browser simply never defines these. They stay in the shared queue until an
 * instance that has a browser picks them up. Claiming the job and throwing does
 * not work: Agenda never re-queues a failed job, so the work is lost.
 */
const browserJobsEnabled = () => process.env.ENABLE_BROWSER_JOBS !== 'false'

let agenda = null

const getAgenda = () => {
  if (!agenda) throw new Error('Agenda not initialized — call initAgenda() first')
  return agenda
}

/**
 * The queue has a connection of its own. Left to open it by itself, the library
 * throws where nobody can catch it, and a short outage ended the whole server.
 */
const connectQueue = () => untilReachable(() => new Promise((resolve, reject) => {
  agenda.database(process.env.MONGODB_URI, 'agenda_jobs', { serverSelectionTimeoutMS: 10000 }, (err) => (err ? reject(err) : resolve()))
}))

const initAgenda = async () => {
  agenda = new Agenda({
    processEvery: '30 seconds',
    maxConcurrency: 3,
    defaultConcurrency: 1,
  })

  const browserJobs = new Set()
  const defineBrowserJob = (name, options, handler) => {
    browserJobs.add(name)
    if (browserJobsEnabled()) agenda.define(name, options, handler)
  }

  /** Jobs of this name that are waiting to run or running right now. */
  const pendingJobs = (...names) => agenda.jobs({
    name: { $in: names },
    $or: [{ nextRunAt: { $ne: null } }, { lockedAt: { $ne: null } }],
  })

  // ── Publish a scheduled/draft post ───────────────────────────────────────
  defineBrowserJob('publish-post', { concurrency: 1 }, async (job) => {
    const { publishPost } = require('../services/posting.service')
    const { postId, attempt = 0 } = job.attrs.data
    try {
      await publishPost(postId)
    } catch (err) {
      const retryDisabled = process.env.DISABLE_AUTO_RETRY === 'true'
      if (!retryDisabled && attempt < 3) {
        const delayMs = (attempt + 1) * 5 * 60 * 1000  // 5 min, 10 min, 15 min
        await agenda.schedule(new Date(Date.now() + delayMs), 'publish-post', { postId, attempt: attempt + 1 })
        logger.info('publish-post: retry scheduled', { postId, attempt: attempt + 1 })
      } else {
        logger.error('publish-post: max retries reached or retry disabled', { postId, retryDisabled })
        // A failed attempt leaves the post "scheduled". With no retry coming,
        // the minute sweep would pick it straight back up, so close it out.
        const Post = require('../models/Post')
        const { explainFailure } = require('../services/posting.service')
        const post = await Post.findOne({ _id: postId, status: 'scheduled' })
        if (post) {
          post.status = 'failed'
          post.automationError = explainFailure(err, post.platform)
          await post.save()
        }
      }
      throw err
    }
  })

  // ── Engagement automation (reply to top tweets) ───────────────────────────
  defineBrowserJob('engage', { concurrency: 2 }, async (job) => {
    const AutomationHub = require('../../automation')
    const { attempt = 0, ...payload } = job.attrs.data
    const health = require('../services/accountHealth.service')
    const isInstagram = payload.platform === 'instagram'
    let account
    let hasStarted = false
    try {
      const PlatformAccount = require('../models/PlatformAccount')
      const { decryptObject } = require('../services/encryption.service')
      account = await PlatformAccount.findOne({ _id: payload.platformAccountId, isActive: true })
        .select('+encryptedCredentials')
      if (!account) throw new Error('No active platform account found for this engagement')

      if (isInstagram) {
        await health.assertUsable(account._id, { kind: 'comment', siblings: await health.findSiblings(account.platform, account.username) })
        await health.recordSessionStart(account)
        hasStarted = true
        payload.guard = require('../services/outreachComments.service').guardFor(account)
      }

      // Read here, not when queued, so a comment always uses the latest brand voice
      const BrandVoice = require('../models/BrandVoice')
      const brandVoice = await BrandVoice.findOne({ user: account.user }).lean()

      const sessionsDir = path.resolve(process.env.SESSIONS_DIR || './automation/sessions')
      await AutomationHub.publish({
        ...payload,
        brandVoice,
        cookie: decryptObject(account.encryptedCredentials),
        username: account.username,
        sessionFile: account.sessionFile ? path.resolve(sessionsDir, account.sessionFile) : null,
      })
      if (hasStarted) await health.recordSuccess(account)
    } catch (err) {
      if (hasStarted) await health.recordFailure(account, err)
      // Instagram is never tried again by itself. After a warning that makes things
      // worse, and the user can simply start another run
      if (isInstagram) throw err
      const retryDisabled = process.env.DISABLE_AUTO_RETRY === 'true'
      if (!retryDisabled && attempt < 2) {
        const delayMs = (attempt + 1) * 3 * 60 * 1000  // 3 min, 6 min
        await agenda.schedule(new Date(Date.now() + delayMs), 'engage', { ...payload, attempt: attempt + 1 })
        logger.info('engage: retry scheduled', { platform: payload.platform, attempt: attempt + 1 })
      }
      throw err
    }
  })

  // ── Publish through an official connection. No browser involved ───────────
  agenda.define('publish-direct', { concurrency: 2 }, async (job) => {
    const { publishDirect } = require('../services/social.service')
    await publishDirect(job.attrs.data.postId)
  })

  agenda.define('check-direct-posts', { concurrency: 1 }, async () => {
    const { checkDirectPosts } = require('../services/social.service')
    await checkDirectPosts()
  })

  agenda.define('queue-posts', { concurrency: 1 }, async () => {
    const { queuePosts } = require('../services/social.service')
    await queuePosts()
  })

  // ── Check and queue due scheduled posts ──────────────────────────────────
  // Runs everywhere. A post that needs a browser waits in the queue for an
  // instance that has one, the others go out from here.
  agenda.define('check-scheduled-posts', { concurrency: 1 }, async () => {
    const { publishJobFor } = require('../services/social.service')
    const Post = require('../models/Post')
    const { settleHandovers } = require('../services/handover.service')
    const { SCHEDULER_BATCH_SIZE } = require('../config/constants')
    await settleHandovers()
    // A post waiting its turn, or waiting out a retry delay, is still
    // "scheduled". Queueing it again would publish early or skip the backoff.
    const queued = (await pendingJobs('publish-post', 'publish-direct')).map((job) => job.attrs.data.postId)
    const duePosts = await Post.find({
      _id: { $nin: queued },
      status: 'scheduled',
      handover: null,
      scheduledAt: { $lte: new Date() },
    })
      .sort({ scheduledAt: 1 })
      .limit(SCHEDULER_BATCH_SIZE)
      .lean()
      .select('platformAccountId publishKey')

    for (const post of duePosts) {
      await agenda.now(await publishJobFor(post), { postId: post._id })
    }

    if (duePosts.length > 0) {
      logger.info(`Scheduler: queued ${duePosts.length} post(s)`)
    }
  })

  // ── Lead discovery for one campaign ──────────────────────────────────────
  defineBrowserJob('discover-leads', { concurrency: 1 }, async (job) => {
    const { campaignId } = job.attrs.data
    const LeadCampaignModel = require('../models/LeadCampaign')
    const c = await LeadCampaignModel.findById(campaignId).select('source').lean()

    // Google campaigns need no account, no cookie and no drafting queue, so
    // they take an entirely separate path.
    if (c?.source === 'google_maps') {
      const { runGoogleDiscovery } = require('../services/googleLeads.service')
      const gResult = await runGoogleDiscovery(campaignId)

      // Keep going until the campaign has the number of qualifying businesses
      // the user asked for. One run is capped for safety, the target is not.
      const LC = require('../models/LeadCampaign')
      const gc = await LC.findById(campaignId)
      if (!gc) return

      gc.emptyRuns = (gResult.saved || 0) > 0 ? 0 : (gc.emptyRuns || 0) + 1
      const wanted = gc.targetLeadCount - gc.stats.qualified
      // A drained candidate pool means more searching will not help
      const giveUp = gc.emptyRuns >= 3 || gResult.poolExhausted

      if (wanted > 0 && !giveUp && gc.status !== 'paused') {
        const nextAt = new Date(Date.now() + 3 * 60 * 1000)
        gc.continuesAt = nextAt
        // Stay "discovering" while a batch is queued. Flipping to "ready"
        // told the user it had finished and stopped the page polling, so the
        // count froze and the next batch appeared never to run.
        gc.status = 'discovering'
        await gc.save()
        await agenda.schedule(nextAt, 'discover-leads', { campaignId })
        await LC.updateOne({ _id: campaignId }, { $set: {
          'progress.phase': 'done',
          'progress.message': `${gc.stats.qualified} of ${gc.targetLeadCount} businesses to call`,
          'progress.current': gc.stats.qualified,
          'progress.total': gc.targetLeadCount,
          'progress.detail': `Batch done. Searching again at ${nextAt.toLocaleTimeString()} for the remaining ${wanted}.`,
          'progress.updatedAt': new Date(),
        } })
        logger.info('discover-leads: google continuation queued', {
          campaignId, have: gc.stats.qualified, want: gc.targetLeadCount,
        })
      } else {
        gc.continuesAt = null
        if (wanted <= 0) gc.status = 'ready'
        await gc.save()
      }
      return
    }

    // Left over from before leads moved to the customer's own browser
    if (!leadsOnServer()) return
    const { runDiscovery } = require('../services/leadGen.service')
    const result = await runDiscovery(campaignId)

    // Draft messages for everything that was just found, spaced out so the
    // AI calls do not all land at once.
    const Lead = require('../models/Lead')
    const fresh = await Lead.find({ campaign: campaignId, status: 'enriched' })
      .sort({ score: -1 })
      .limit(result.saved || 0)
      .select('_id')
      .lean()

    let delayMs = 0
    for (const { _id } of fresh) {
      await agenda.schedule(new Date(Date.now() + delayMs), 'draft-lead-dm', { leadId: _id })
      delayMs += 8000
    }
    logger.info('discover-leads: queued drafting', { campaignId, leads: fresh.length })

    // ── Continue toward the campaign target ────────────────────────────────
    // A single run stops at the per-run safety caps, which are deliberately
    // well below the hourly budget. Asking for 100 leads therefore takes
    // several runs. Queue the next one automatically so the target means what
    // the user expects, rather than silently falling short.
    const LeadCampaign = require('../models/LeadCampaign')
    const { BUDGET } = require('../services/accountHealth.service')
    const campaign = await LeadCampaign.findById(campaignId)
    if (!campaign) return

    const saved = result.saved || 0
    campaign.emptyRuns = saved > 0 ? 0 : (campaign.emptyRuns || 0) + 1

    const stillWanted = campaign.targetLeadCount - campaign.stats.qualified
    const exhausted = campaign.emptyRuns >= 3

    if (stillWanted > 0 && !exhausted && campaign.status !== 'paused') {
      const nextAt = new Date(Date.now() + BUDGET.minSessionGapMs)
      campaign.continuesAt = nextAt
      campaign.status = 'discovering'   // keep the UI polling between batches
      await campaign.save()
      await agenda.schedule(nextAt, 'discover-leads', { campaignId })

      await LeadCampaign.updateOne({ _id: campaignId }, {
        $set: {
          'progress.phase': 'done',
          'progress.message': `${campaign.stats.qualified} of ${campaign.targetLeadCount} leads found`,
          'progress.current': campaign.stats.qualified,
          'progress.total': campaign.targetLeadCount,
          'progress.detail': `Batch done. Searching again at ${nextAt.toLocaleTimeString()}. `
            + 'Runs are spaced out to keep the account safe.',
          'progress.updatedAt': new Date(),
        },
      })
      logger.info('discover-leads: continuation queued', {
        campaignId, have: campaign.stats.qualified, want: campaign.targetLeadCount, nextAt,
      })
    } else {
      campaign.continuesAt = null
      if (stillWanted <= 0) campaign.status = 'ready'
      await campaign.save()

      if (exhausted) {
        await LeadCampaign.updateOne({ _id: campaignId }, {
          $set: {
            'progress.phase': 'done',
            'progress.message': `Stopped at ${campaign.stats.qualified} leads`,
            'progress.detail': 'Three runs in a row found nothing new. Try widening the niche, '
              + 'adding locations, or relaxing the filters.',
            'progress.updatedAt': new Date(),
          },
        })
      }
    }
  })

  // ── AI qualification + DM drafting for one lead ──────────────────────────
  agenda.define('draft-lead-dm', { concurrency: 2 }, async (job) => {
    const { draftForLead } = require('../services/leadGen.service')
    await draftForLead(job.attrs.data.leadId)
  })

  // ── Send one approved DM ─────────────────────────────────────────────────
  defineBrowserJob('send-lead-dm', { concurrency: 1 }, async (job) => {
    const { sendLeadDm } = require('../services/leadGen.service')
    const { leadId, attempt = 0 } = job.attrs.data
    if (!leadsOnServer()) return
    try {
      const result = await sendLeadDm(leadId)
      // A deferred send is not a failure. The dispatcher will pick it up in
      // the next window rather than burning a retry now.
      if (result.deferred) logger.info('send-lead-dm: deferred', { leadId, reason: result.reason })
    } catch (err) {
      const { OUTREACH } = require('../config/constants')
      if (process.env.DISABLE_AUTO_RETRY !== 'true' && attempt < OUTREACH.dm.maxSendAttempts - 1) {
        const delayMs = (attempt + 1) * 10 * 60 * 1000  // 10 min, 20 min
        await agenda.schedule(new Date(Date.now() + delayMs), 'send-lead-dm', { leadId, attempt: attempt + 1 })
        logger.info('send-lead-dm: retry scheduled', { leadId, attempt: attempt + 1 })
      }
      throw err
    }
  })

  // ── Drip dispatcher: release approved DMs inside each campaign's window ──
  defineBrowserJob('dispatch-dm-queue', { concurrency: 1 }, async () => {
    const LeadCampaign = require('../models/LeadCampaign')
    const Lead = require('../models/Lead')
    const { OUTREACH } = require('../config/constants')
    const { canSendNow, resetDailyCounterIfNeeded } = require('../services/leadGen.service')

    const active = await LeadCampaign.find({ status: { $in: ['ready', 'sending'] } })
    const queuedLeads = (await pendingJobs('send-lead-dm')).map((job) => job.attrs.data.leadId)

    for (const campaign of active) {
      await resetDailyCounterIfNeeded(campaign)

      const gate = canSendNow(campaign)
      if (!gate.allowed) continue

      // In review mode only human-approved leads go out. In autoSend mode a
      // finished draft is enough.
      const sendableStatuses = campaign.messageSettings?.autoSend
        ? ['approved', 'drafted']
        : ['approved']

      const budget = gate.capToday - campaign.sentToday
      if (budget <= 0) continue

      // This sweep runs every 10 minutes but one batch can take hours. Let it
      // drain first, or each sweep queues the same leads again and overlapping
      // batches destroy the gaps between sends.
      if (await Lead.exists({ campaign: campaign._id, _id: { $in: queuedLeads } })) continue

      const queue = await Lead.find({
        campaign: campaign._id,
        status: { $in: sendableStatuses },
      })
        .sort({ score: -1 })
        .limit(budget)
        .select('_id')
        .lean()

      if (!queue.length) continue

      // Stagger sends across the rest of the window with random gaps. Sending
      // the whole day's batch back to back is the fastest way to get flagged.
      let offset = randomGap()
      for (const { _id } of queue) {
        await agenda.schedule(new Date(Date.now() + offset), 'send-lead-dm', { leadId: _id })
        offset += randomGap()
      }

      if (campaign.status !== 'sending') {
        campaign.status = 'sending'
        await campaign.save()
      }

      logger.info('dispatch-dm-queue: scheduled sends', {
        campaignId: String(campaign._id),
        queued: queue.length,
        capToday: gate.capToday,
      })
    }

    function randomGap() {
      const { minGapMs, maxGapMs } = OUTREACH.dm
      return Math.floor(Math.random() * (maxGapMs - minGapMs + 1)) + minGapMs
    }
  })

  // ── Poll the inbox for replies and opt-outs ──────────────────────────────
  defineBrowserJob('check-lead-replies', { concurrency: 1 }, async () => {
    const LeadCampaign = require('../models/LeadCampaign')
    const { syncReplies } = require('../services/leadGen.service')

    // One inbox read per sending account covers all of that account's
    // campaigns, so only the most recent campaign per account is polled.
    const campaigns = await LeadCampaign.find({
      status: { $in: ['ready', 'sending', 'paused'] },
    }).sort({ updatedAt: -1 })

    const seenAccounts = new Set()
    for (const campaign of campaigns) {
      const key = String(campaign.platformAccountId)
      if (seenAccounts.has(key)) continue
      seenAccounts.add(key)
      try {
        await syncReplies(campaign._id)
      } catch (err) {
        logger.warn('check-lead-replies: sync failed', { campaignId: String(campaign._id), err: err.message })
      }
    }
  })

  // ── Follow-up sequencing ──────────────────────────────────────────────────
  // Drafts the next touch for leads whose wait has elapsed. Drafting rather
  // than sending keeps a human in the loop, the same as a first message.
  agenda.define('prepare-followups', { concurrency: 1 }, async () => {
    const { prepareDueFollowUps } = require('../services/followUp.service')
    const prepared = await prepareDueFollowUps({ limit: 25 })
    if (prepared.length) {
      logger.info('prepare-followups: drafts ready for review', { count: prepared.length })
    }
  })

  // ── WhatsApp outbound queue ───────────────────────────────────────────────
  // Without this the queue fills and nothing sends, which looks identical to a
  // broken WAHA connection.
  try {
    const { defineWhatsAppSender } = require('./whatsappSender.job')
    defineWhatsAppSender(agenda)
  } catch (err) {
    logger.warn('WhatsApp sender job not registered', { err: err.message })
  }

  // ── Nightly: reset daily platform post counts ─────────────────────────────
  agenda.define('reset-daily-counts', { concurrency: 1 }, async () => {
    const PlatformAccount = require('../models/PlatformAccount')
    await PlatformAccount.updateMany({}, { dailyPostCount: 0, dailyCountResetAt: new Date() })
    logger.info('Daily post counts reset')
  })

  // ── Hourly: delete the files of posts that went out a week ago ────────────
  agenda.define('clear-posted-media', { concurrency: 1 }, async () => {
    const { clearPostedMedia } = require('../services/postMedia.service')
    await clearPostedMedia()
  })

  // ── Hourly: end paid plans that ran out ───────────────────────────────────
  agenda.define('expire-plans', { concurrency: 1 }, async () => {
    const { expirePlans } = require('../services/paystack.service')
    await expirePlans()
  })

  // ── Delete finished one-off jobs to keep MongoDB clean ────────────────────
  // "complete" also fires after every run of a repeating job, successful or not.
  // Removing those would end the schedule after its first run.
  agenda.on('complete', (job) => {
    if (job.attrs.repeatInterval || job.attrs.nextRunAt) return
    job.remove().catch((err) => {
      logger.warn('Could not remove finished job', { name: job.attrs.name, code: err.code, err: err.message })
    })
  })

  // Without a listener, Node treats an "error" event as fatal
  agenda.on('error', (err) => logger.error('Job queue error', { err: err.message }))

  agenda.on('fail', (err, job) => {
    logger.error(`Job failed: ${job.attrs.name}`, { err: err.message, jobId: job.attrs._id })
    // Robot jobs fail on what a platform does. The customer sees those
    if (!browserJobs.has(job.attrs.name)) alertOwner(`Job failed: ${job.attrs.name}`, err)
  })

  await connectQueue()
  await agenda.start()

  // Agenda skips a job that is already scheduled, so doing this again after a
  // dropped connection is safe
  await untilReachable(async () => {
    // Only schedule the browser-dependent sweeps where a browser can actually run
    if (browserJobsEnabled()) {
      if (leadsOnServer()) {
        await agenda.every('10 minutes', 'dispatch-dm-queue', {}, { skipImmediate: true })
        await agenda.every('30 minutes', 'check-lead-replies', {}, { skipImmediate: true })
      } else {
        // Repeating jobs live in the database, so an earlier start left them there
        await agenda.cancel({ name: { $in: ['dispatch-dm-queue', 'check-lead-replies', 'send-lead-dm'] } })
      }
    } else {
      logger.info('Browser jobs disabled on this instance (ENABLE_BROWSER_JOBS=false)')
    }
    await agenda.every('1 minute', 'check-scheduled-posts', {}, { skipImmediate: true })
    await agenda.every('1 minute', 'check-direct-posts', {}, { skipImmediate: true })
    await agenda.every('1 minute', 'queue-posts', {}, { skipImmediate: true })
    await agenda.every('1 day', 'reset-daily-counts', {}, { skipImmediate: true })
    await agenda.every('30 seconds', 'whatsapp:drain-queue', {}, { skipImmediate: true })
    await agenda.every('1 hour', 'prepare-followups', {}, { skipImmediate: true })
    await agenda.every('1 hour', 'expire-plans', {}, { skipImmediate: true })
    await agenda.every('1 hour', 'clear-posted-media', {}, { skipImmediate: true })
  })

  logger.info('Agenda job queue started')
  return agenda
}

module.exports = { getAgenda, initAgenda, browserJobsEnabled }
