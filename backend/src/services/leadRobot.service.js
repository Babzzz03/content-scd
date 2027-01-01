/**
 * The lead robot, working in the customer's own Chrome through the extension.
 *
 * The extension is only the hands. It asks "what now?", does that one thing on
 * instagram.com, and reports what it saw. Every limit, filter and decision about
 * who may be messaged is made here, where it cannot be skipped.
 *
 * No session cookie is involved: the customer is simply signed in, on their own
 * computer and connection. Finding leads does not even need that. It reads the
 * pages that Instagram shows to everybody.
 *
 * Steps it can be given:
 *   who                 which account is signed in
 *   get {path}          read the posts on a public page, without the account
 *   chat {username}     open the conversation with one person and read it
 *   open {url}          go to a page
 *   like                like the open post
 *   message {username, text}   into the conversation that was just read
 *   wait {ms}           rest, so the pace stays human
 *   done {message}
 */
const crypto = require('crypto')

const Lead = require('../models/Lead')
const LeadCampaign = require('../models/LeadCampaign')
const LeadRun = require('../models/LeadRun')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const health = require('./accountHealth.service')
const firstComment = require('./leadFirstComment.service')
const leadGen = require('./leadGen.service')
const { passesHardFilters } = require('./leadScoring.service')
const { isOptOut } = require('../../automation/platforms/instagram/workflows/checkDmReplies')
const { OUTREACH } = require('../config/constants')
const logger = require('../utils/logger')

const { discovery, dm } = OUTREACH

/** One wait is never longer than this, so we notice a closed window soon */
const MAX_WAIT_MS = 45_000
/** After the last message. Closing the window at once could cut off a slow connection */
const LAST_WAIT_MS = 15_000
/** Without a sign of life for this long, the window was closed */
const ALIVE_MS = 3 * 60_000
/** A person does not look at new shops all day. After this many it is enough for now */
const MAX_PROFILES_PER_RUN = 75
const MAX_MISSES = 3
// Searches in a row that show nobody, before anybody was seen at all
const MAX_EMPTY = 8
/** Asking Instagram the same thing twice in a row finds nobody new */
const SEARCH_AGAIN_MS = 60 * 60_000
const PLAN_KEEPS_MS = 3 * 24 * 60 * 60_000

/** Only what a person approved, unless they chose otherwise for this campaign */
const approvedIn = (campaign) => ({
  campaign: campaign._id,
  optedOut: { $ne: true },
  status: { $in: campaign.messageSettings?.autoSend ? ['approved', 'drafted'] : ['approved'] },
})
const sendable = (campaign) => ({ ...approvedIn(campaign), ...firstComment.readyFilter(campaign) })

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const hash = (code) => crypto.createHash('sha256').update(code).digest('hex')
const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
const pick = (list = []) => list[Math.floor(Math.random() * list.length)] || ''
const profileUrl = (username) => `https://www.instagram.com/${username}/`
const isAlive = (run, now = Date.now()) => run.status === 'running' && now - run.lastStepAt < ALIVE_MS

// ─── Start and stop ───────────────────────────────────────────────────────────

const end = async (run, message, { isProblem = false } = {}) => {
  run.status = isProblem ? 'stopped' : 'done'
  Object.assign(run, { message, isProblem, pending: null })
  await run.save()
  return { do: 'done', message, isProblem }
}

/**
 * Enter was pressed, or might have been, and we never saw how it ended. It must
 * not be sent again by itself: only the customer can look.
 */
const markUnclear = async (leadId) => {
  const { modifiedCount } = await Lead.updateOne({ _id: leadId, status: 'queued' }, {
    status: 'failed',
    sendError: 'We could not see if this message was sent. Look in your Instagram messages before you try again.',
  })
  if (modifiedCount) logger.warn('Lead message ended unclear', { leadId })
}

const closeOldRuns = async (accountIds) => {
  for (const run of await LeadRun.find({ account: { $in: accountIds }, status: 'running' })) {
    if (isAlive(run)) throw fail('Your Instagram window is already working. Wait until it is done, or press Stop first.', 409)
    if (run.pending?.do === 'message') await markUnclear(run.lead)
    await end(run, 'The Instagram window was closed.', { isProblem: true })
  }
}

const start = async (user, campaignId, kind) => {
  if (!['find', 'send', 'replies'].includes(kind)) throw fail('Unknown task')
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: user._id, source: { $ne: 'google_maps' } })
  if (!campaign) throw fail('Campaign not found', 404)
  if (campaign.status === 'paused' && kind !== 'replies') throw fail('This campaign is paused. Press Resume first.')

  const account = await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: user._id, isActive: true })
  if (!account) throw fail('The Instagram account of this campaign is no longer connected. Connect it in Settings.')
  const siblings = await health.findSiblings('instagram', account.username)
  await closeOldRuns(siblings.map((a) => a._id))

  const gate = health.canRun(account, { kind: { find: 'discovery', send: 'dm', replies: 'check' }[kind], siblings, isOwnBrowser: true })
  if (!gate.ok) throw fail(gate.reason, 409)

  if (kind === 'find') {
    await user.resetUsageIfNeeded()
    if (leadGen.leadsWanted(campaign, user) <= 0) throw fail('This campaign already has the number of leads you asked for.')
    const last = await lastPlan(campaign)
    if (last?.isUsedUp && Date.now() - last.at < SEARCH_AGAIN_MS) throw fail('This search was finished just now. Add a niche or a location, or try again in an hour.')
  }
  if (kind === 'send') {
    await leadGen.resetDailyCounterIfNeeded(campaign)
    const problem = whyNoSending(campaign, siblings)
    if (problem) throw fail(problem)
    if (!(await nextLead(campaign))) {
      throw fail(await Lead.exists(approvedIn(campaign))
        ? 'Your approved people need a comment first, or got one today. Their messages can go out from the next day on. See "Comment first".'
        : 'There are no approved messages to send. Approve some first.')
    }
  }

  const code = crypto.randomBytes(32).toString('hex')
  const run = await LeadRun.create({
    user: user._id, account: account._id, campaign: campaign._id, kind, codeHash: hash(code), message: 'Opening Instagram',
  })
  // Left behind by the old robot on the server, which wrote its state here
  const isStale = ['draft', 'discovering', 'error'].includes(campaign.status)
  await LeadCampaign.updateOne({ _id: campaign._id }, { lastError: null, ...(isStale && { status: 'ready' }) })
  return { run, code }
}

const stop = async (userId, runId, message = 'Stopped by you.') => {
  const run = await LeadRun.findOne({ _id: runId, user: userId, status: 'running' })
  if (!run) return
  if (run.pending?.do === 'message') await markUnclear(run.lead)
  await end(run, message)
}

/** The latest run of a campaign and what the account may still do today. */
const status = async (userId, campaignId) => {
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: userId })
  if (!campaign) throw fail('Campaign not found', 404)
  const account = await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: userId })
  const siblings = account ? await health.findSiblings('instagram', account.username) : []
  const allowance = health.dmAllowance(siblings, { useWarmup: campaign.messageSettings?.useWarmup })
  const cap = Math.min(allowance.cap, leadGen.resolveDailyCap(campaign))
  const [approved, ready] = await Promise.all([Lead.countDocuments(approvedIn(campaign)), Lead.countDocuments(sendable(campaign))])
  return {
    run: await latest(userId, campaignId),
    account: account && { username: account.username, needsConfirming: health.worstHealth(siblings).health === 'checkpointed' },
    today: { cap, sent: allowance.sent, left: Math.max(0, cap - allowance.sent) },
    ready,
    /** Approved, but without a comment yet or commented on today */
    notYet: approved - ready,
  }
}

const latest = async (userId, campaignId) => {
  const run = await LeadRun.findOne({ user: userId, campaign: campaignId }).sort({ createdAt: -1 })
    .select('kind status message isProblem checked found sent lastStepAt createdAt')
  if (!run) return null
  const hasStopped = run.status === 'running' && !isAlive(run)
  return {
    id: run._id, kind: run.kind, checked: run.checked, found: run.found, sent: run.sent, createdAt: run.createdAt,
    isRunning: isAlive(run),
    isProblem: run.isProblem || hasStopped,
    message: hasStopped ? 'The Instagram window was closed. Start again to go on.' : run.message,
  }
}

/**
 * Instagram asked to confirm who this is, and the customer says they have. Only
 * their word counts here: the next run looks for the warning before anything else.
 */
const confirmedIdentity = async (userId, campaignId) => {
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: userId })
  const account = campaign && await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: userId })
  if (!account) throw fail('Campaign not found', 404)
  for (const row of await health.findSiblings('instagram', account.username)) {
    if (row.health === 'checkpointed') await health.clearHealth(row._id)
  }
}

// ─── Reading what came back ───────────────────────────────────────────────────

/** Words that recordFailure knows. A warning ends the run, whatever we were doing. */
const problemIn = ({ warning, status, note = '' }, username) => {
  if (warning === 'checkpoint' || /challenge_required|checkpoint/i.test(note)) return 'Instagram checkpoint: confirm that it is you in the Instagram window. Nothing runs until you have.'
  if (warning === 'blocked' || status === 429 || /wait a few minutes/i.test(note)) return 'Instagram rate limit: it asked us to slow down, so we stopped.'
  if (warning === 'signed_out' || /login_required/i.test(note)) return `You are not signed in to Instagram in this browser. Sign in as @${username} in the Instagram window, then start again.`
  return null
}

// ─── Finding leads ────────────────────────────────────────────────────────────

const searchKey = ({ niches, locations, extraHashtags }) => JSON.stringify(['public', niches, locations, extraHashtags])

/** Where the last search of this campaign stopped, as long as it asked for the same. */
const lastPlan = async (campaign) => {
  const last = await LeadRun.findOne({ campaign: campaign._id, kind: 'find', 'plan.key': searchKey(campaign.search) }).sort({ createdAt: -1 })
  if (!last || Date.now() - last.createdAt > PLAN_KEEPS_MS) return null
  const { topics, candidates, seen } = last.plan
  // It showed nobody, so there is nothing to go on with
  if (!seen) return null
  return { plan: last.plan, at: last.updatedAt, isUsedUp: !topics.length && !candidates.length }
}

/** "Web design" becomes web-design, which is how Instagram names the page about it */
const slugOf = (words) => String(words).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)

/**
 * The topics to look at. The plain niche first, with and without spaces: those
 * are two different pages. Few topics exist for a single town.
 */
const topicsOf = ({ niches = [], locations = [], extraHashtags = [], generatedQueries = [] }) => [...new Set([
  ...niches,
  ...niches.map((niche) => slugOf(niche).replace(/-/g, '')),
  ...niches.flatMap((niche) => locations.map((place) => `${niche} ${place}`)),
  ...extraHashtags,
  ...generatedQueries,
].map(slugOf).filter(Boolean))]

const makePlan = async (campaign) => {
  // People already found but not looked at yet cost nothing to come back to
  const last = await lastPlan(campaign)
  if (last && !last.isUsedUp) return last.plan

  await leadGen.ensureQueries(campaign)
  const topics = topicsOf(campaign.search)
  if (!topics.length) throw fail('This campaign has no niche or location to search for.')
  return { key: searchKey(campaign.search), topics, candidates: [], seen: 0, empty: 0 }
}

const CODE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const INSTAGRAM_EPOCH = 1314220021721n

/** The code of a post holds its number, and that holds the moment it was made. */
const postedAt = (code) => {
  const number = [...code.slice(0, 11)].reduce((sum, letter) => sum * 64n + BigInt(CODE_LETTERS.indexOf(letter)), 0n)
  return new Date(Number((number >> 23n) + INSTAGRAM_EPOCH))
}

/** One lead out of one of their posts and the latest others that are shown with it. */
const leadFromPosts = (posts, candidate, search) => {
  const own = posts.filter((p) => String(p.username).toLowerCase() === candidate.username && /^[\w-]{5,40}$/.test(p.code))
  if (!own.length) return null
  const newest = own.sort((a, b) => postedAt(b.code) - postedAt(a.code))
  const captions = newest.map((p) => String(p.caption || '').trim()).filter(Boolean)
  const everything = captions.join('\n').toLowerCase()
  // The one to comment on. Hashtags alone say nothing to answer to
  const spoken = newest.find((p) => String(p.caption || '').replace(/[#@]\S+/g, '').trim().length >= 20)
  return {
    firstComment: spoken && { postUrl: `https://www.instagram.com/p/${spoken.code}/`, postText: String(spoken.caption).trim().slice(0, 2000) },
    username: candidate.username,
    // Many write their name in fancy letters, which nobody can search for
    fullName: String(own.find((p) => p.name)?.name || '').normalize('NFKC').slice(0, 120),
    isVerified: own.some((p) => p.isVerified),
    recentPosts: captions.slice(0, 5).map((text) => `- ${text.replace(/\s+/g, ' ').slice(0, 380)}`).join('\n'),
    lastPostAt: postedAt(newest[0].code),
    enrichedVia: 'post',
    followers: null, following: null, postsCount: null,
    profileUrl: profileUrl(candidate.username),
    niche: pick(search.niches),
    // Only when they say so themselves
    location: search.locations.find((place) => everything.includes(place.toLowerCase())) || '',
    discoveredVia: { type: 'search', query: candidate.topic.replace(/-/g, ' ') },
  }
}

const readTopic = (run, posts, topic) => {
  const { plan } = run
  const known = new Set(plan.candidates.map((c) => c.username))
  for (const { username, code } of posts ?? []) {
    const name = String(username).toLowerCase()
    if (known.has(name) || !/^[\w.]{1,30}$/.test(name) || !/^[\w-]{5,40}$/.test(code)) continue
    known.add(name)
    plan.seen += 1
    plan.candidates.push({ username: name, code, topic })
  }
  plan.empty = posts?.length ? 0 : plan.empty + 1
}

const checkCandidate = async (run, campaign, posts, candidate) => {
  run.checked += 1
  campaign.stats.enriched += 1
  const profile = leadFromPosts(posts ?? [], candidate, campaign.search)
  const verdict = profile && passesHardFilters(profile, campaign.filters.toObject?.() ?? campaign.filters)
  const lead = verdict?.pass && await leadGen.saveLead(campaign, profile)
  if (!lead) {
    campaign.stats.skipped += 1
    return
  }
  run.found += 1
  campaign.stats.qualified += 1
  await User.updateOne({ _id: run.user }, { $inc: { 'usage.leadsThisMonth': 1 } })
  const { getAgenda } = require('../jobs/agenda')
  await getAgenda().now('draft-lead-dm', { leadId: lead._id })
    .catch((err) => logger.warn('Could not queue the draft', { leadId: lead._id, err: err.message }))
}

const NOBODY_SEEN = 'Instagram has no public posts about these niches, so we stopped. Try more common words, for example "web design agency" or "bakery".'

const nextFind = async (run, campaign, _account, answer) => {
  if (!run.plan.topics) run.plan = await makePlan(campaign)
  const { plan } = run
  const { note } = run.pending || {}

  if (run.pending?.do === 'get' && note) {
    // A page that no longer exists is an answer too
    const isAnswer = Array.isArray(answer.posts) || answer.status === 404
    run.misses = isAnswer ? 0 : run.misses + 1
    if (!isAnswer) logger.warn('Instagram page could not be read', { runId: run._id, status: answer.status, note: answer.note })
    if (note.topic) readTopic(run, answer.posts, note.topic)
    if (note.candidate) {
      await checkCandidate(run, campaign, answer.posts, note.candidate)
      await campaign.save()
    }
    run.markModified('plan')
    if (run.misses >= MAX_MISSES) return end(run, 'Instagram stopped showing us its public pages, so we stopped too. Try again in an hour.', { isProblem: true })
    if (!plan.seen && plan.empty >= MAX_EMPTY) return end(run, NOBODY_SEEN, { isProblem: true })
    return { do: 'wait', ms: between(discovery.pageGapMinMs, discovery.pageGapMaxMs) }
  }

  const user = await User.findById(run.user)
  try {
    if (leadGen.leadsWanted(campaign, user) <= 0) return end(run, `Done. Your campaign has the ${campaign.stats.qualified} leads you asked for.`)
  } catch {
    return end(run, `${run.found} new leads. You have reached the number of leads in your plan for this month.`)
  }

  const summary = `${run.checked} profiles checked, ${run.found} new leads`
  if (run.checked >= MAX_PROFILES_PER_RUN) return end(run, `Enough for now. ${summary}. Go on later today.`)

  // ── People first. Another topic only when there is nobody left to look at ──
  const known = plan.candidates.length && new Set(await Lead.distinct('externalId', { user: run.user, source: 'instagram', externalId: { $in: plan.candidates.map((c) => c.username) } }))
  if (known) plan.candidates = plan.candidates.filter((c) => !known.has(c.username))
  run.markModified('plan')

  const candidate = plan.candidates.shift()
  if (candidate) {
    run.message = `Looking at @${candidate.username}. ${summary}`
    return { do: 'get', path: `/p/${candidate.code}/`, note: { candidate } }
  }
  const topic = plan.topics.shift()
  if (topic) {
    run.message = `Searching "${topic.replace(/-/g, ' ')}". ${summary}`
    return { do: 'get', path: `/popular/${topic}/`, note: { topic } }
  }
  if (!plan.seen) return end(run, NOBODY_SEEN, { isProblem: true })
  campaign.lastDiscoveryAt = new Date()
  await campaign.save()
  return end(run, `Done. ${summary}. For more, add another niche.`)
}

// ─── Conversations ────────────────────────────────────────────────────────────

const INBOX_URL = 'https://www.instagram.com/direct/inbox/'
const CHAT_UNREADABLE = 'Instagram may have changed its messages page, so we stopped.'
/** One earlier conversation is normal. This many in a row means we misread the page */
const MAX_TALKED = 3

// ─── Replies ──────────────────────────────────────────────────────────────────

/** More than this at once is not how a person reads their messages */
const MAX_CHATS_PER_CHECK = 15
/** Somebody who has not answered for this long will not */
const WATCH_MS = 30 * 24 * 60 * 60_000

/** What they wrote last, if it is new to us. An opt-out counts for every campaign. */
const readChat = async (run, lead, { theirs, url }) => {
  if (!theirs || typeof theirs !== 'string') return { replies: 0, optOuts: 0 }
  const text = theirs.slice(0, 500)
  const isKnown = lead.status === 'replied' && lead.replyPreview === text
  if (isKnown) return { replies: 0, optOuts: 0 }
  return leadGen.applyReplies(run.user, [{
    username: lead.username, text, optOut: isOptOut(theirs), repliedAt: new Date(),
    threadUrl: /^https:\/\/www\.instagram\.com\/direct\/t\/[\w-]+\/?$/.test(url) ? url : '',
  }])
}

const repliesSummary = ({ replies, optOuts, unread }) => {
  const found = replies || optOuts
    ? `${replies} new ${replies === 1 ? 'reply' : 'replies'}${optOuts ? `, and ${optOuts} asked not to be contacted` : ''}.`
    : 'No new replies.'
  return unread ? `${found} ${unread} ${unread === 1 ? 'conversation' : 'conversations'} could not be read.` : found
}

const nextReplies = async (run, _campaign, _account, answer) => {
  if (!run.plan.chats) {
    // Those who have waited longest for a look come first
    const leads = await Lead.find({
      user: run.user, source: 'instagram', status: { $in: ['messaged', 'replied'] }, messagedAt: { $gt: new Date(Date.now() - WATCH_MS) },
    }).sort({ chatReadAt: 1, messagedAt: 1 }).limit(MAX_CHATS_PER_CHECK).select('_id')
    run.plan = { chats: leads.map((l) => String(l._id)), replies: 0, optOuts: 0, unread: 0 }
    if (!leads.length) return end(run, 'Nobody to check yet. Send some messages first.')
    run.message = 'Opening your messages'
    return { do: 'open', url: INBOX_URL, note: {} }
  }
  const { plan } = run
  run.markModified('plan')
  if (run.pending.do === 'chat') {
    const lead = await Lead.findById(run.pending.note.lead)
    if (lead) {
      await Lead.updateOne({ _id: lead._id }, { chatReadAt: new Date() })
      if (answer.chat === 'read') {
        const { replies, optOuts } = await readChat(run, lead, answer)
        plan.replies += replies
        plan.optOuts += optOuts
        run.misses = 0
      } else {
        plan.unread += 1
        run.misses += 1
        // Not them but the page. The others would go the same way
        if (run.misses >= 2) {
          logger.warn('Instagram conversations could not be read', { runId: run._id, detail: String(answer.detail).slice(0, 100) })
          return end(run, `${repliesSummary(plan)} ${CHAT_UNREADABLE}`, { isProblem: true })
        }
      }
    }
    if (plan.chats.length) return { do: 'wait', ms: between(3000, 8000), note: {} }
  }
  const id = plan.chats.shift()
  const lead = id && await Lead.findById(id)
  if (!lead) return end(run, repliesSummary(plan))
  run.message = `Looking for an answer from @${lead.username}`
  return { do: 'chat', username: lead.username, note: { lead: id } }
}

// ─── Sending ──────────────────────────────────────────────────────────────────

const nextLead = (campaign) => Lead.findOne(sendable(campaign)).sort({ score: -1 })

const whyNoSending = (campaign, siblings) => {
  const gate = leadGen.canSendNow(campaign)
  if (!gate.allowed) return gate.reason
  const { left, cap } = health.dmAllowance(siblings, { useWarmup: campaign.messageSettings?.useWarmup })
  return left ? null : `This account has sent its ${cap} messages for today. The number grows a little every day you use it.`
}

/** The next person, or what to say when there is nobody to write to now. */
const whoIsNext = async (run, campaign, account) => {
  await leadGen.resetDailyCounterIfNeeded(campaign)
  const siblings = await health.findSiblings('instagram', account.username)
  const problem = whyNoSending(campaign, siblings)
  const lead = !problem && await nextLead(campaign)
  if (lead) return { lead }
  const sent = `${run.sent} ${run.sent === 1 ? 'message' : 'messages'} sent.`
  return { ending: problem ? `${sent} ${problem}` : `Done. ${sent}` }
}

const beginLead = async (run, campaign, account) => {
  const { lead, ending } = await whoIsNext(run, campaign, account)
  if (!lead) return end(run, ending)
  run.lead = lead._id
  const reason = await leadGen.whyNotSend(lead)
  if (reason) {
    await closeLead(lead, campaign, reason)
    return beginLead(run, campaign, account)
  }
  run.message = `Looking at the page of @${lead.username}`
  return { do: 'open', url: profileUrl(lead.username), note: { page: 'profile' } }
}

const closeLead = async (lead, campaign, reason) => {
  lead.status = 'skipped'
  lead.skipReason = reason
  await lead.save()
  campaign.stats.skipped += 1
  await campaign.save()
}

const SEND_STEPS = {
  /** Their conversation, read a moment before we write in it */
  chat: async (run, campaign, account, lead, answer) => {
    if (answer.chat === 'refused') {
      await closeLead(lead, campaign, 'This account does not take messages from you')
      return pauseBeforeNext(run, campaign, account, dm.skipGapMs)
    }
    // Without reading it we cannot know if they said stop, or were written to by hand
    if (answer.chat !== 'read' || !Number.isInteger(answer.count)) {
      logger.warn('Instagram conversation could not be read', { runId: run._id, detail: String(answer.detail).slice(0, 100) })
      return end(run, `${run.sent} sent. We could not read your conversation with @${lead.username}, so nothing was sent to them. ${CHAT_UNREADABLE}`, { isProblem: true })
    }
    await readChat(run, lead, answer)
    const fresh = await Lead.findById(lead._id)
    const reason = await leadGen.whyNotSend(fresh)
    if (reason) {
      if (!['opted_out', 'replied', 'messaged'].includes(fresh.status)) await closeLead(fresh, campaign, reason)
      return pauseBeforeNext(run, campaign, account, dm.skipGapMs)
    }
    // A follow-up has a conversation by nature. A first message must not
    if (!fresh.touches && answer.count) {
      await closeLead(fresh, campaign, 'You already have a conversation with this account')
      run.talked += 1
      if (run.talked >= MAX_TALKED) return end(run, `${run.sent} sent. ${MAX_TALKED} people in a row already had a conversation with you, which is unusual. Look in your Instagram messages before you go on.`, { isProblem: true })
      return pauseBeforeNext(run, campaign, account, dm.skipGapMs)
    }
    run.talked = 0
    // Saved before it goes out. If we never hear back, it is not sent again
    fresh.status = 'queued'
    fresh.sendAttempts += 1
    await fresh.save()
    run.message = `Writing to @${fresh.username}`
    return { do: 'message', username: fresh.username, text: (fresh.approvedMessage || fresh.draftMessage).trim(), note: {} }
  },

  open: async (run, campaign, account, lead, answer) => {
    const { page } = run.pending.note
    const settings = campaign.messageSettings || {}
    if (page === 'profile') {
      if (answer.isMissing) {
        await closeLead(lead, campaign, 'This account no longer exists')
        return beginLead(run, campaign, account)
      }
      const count = settings.engageBeforeDm === false || lead.touches ? 0 : settings.engageLikes ?? 2
      run.plan = { posts: (answer.posts || []).filter((p) => /^\/([\w.]+\/)?(p|reel)\/[\w-]+\/?$/.test(p)).slice(0, count) }
    }
    if (page === 'post') return { do: 'like', note: {} }
    if (page === 'messages') {
      run.message = `Reading your conversation with @${lead.username} first`
      return { do: 'chat', username: lead.username, note: {} }
    }
    return { do: 'wait', ms: between(4000, 9000), note: { then: 'go on' } }
  },

  like: async () => ({ do: 'wait', ms: between(3000, 8000), note: { then: 'go on' } }),

  message: async (run, campaign, account, lead, answer) => {
    const text = (lead.approvedMessage || lead.draftMessage).trim()
    if (answer.result === 'sent') {
      await leadGen.recordSent(lead, campaign, account, { message: text, threadUrl: answer.url })
      run.sent += 1
    } else if (answer.result === 'refused') {
      await closeLead(lead, campaign, 'This account does not take messages from you')
    } else if (answer.result === 'failed') {
      // Nothing was pressed, so trying again later is safe
      const isLast = lead.sendAttempts >= dm.maxSendAttempts
      lead.status = isLast ? 'failed' : 'approved'
      lead.sendError = `Instagram's message window did not work as expected${answer.detail ? ` (${answer.detail})` : ''}.`
      await lead.save()
      run.misses += 1
      if (run.misses >= 2) return end(run, `${run.sent} sent. ${lead.sendError} We stopped, and nothing was sent twice.`, { isProblem: true })
    } else {
      await markUnclear(lead._id)
      return end(run, `We could not see if the message to @${lead.username} was sent. Look in your Instagram messages.`, { isProblem: true })
    }
    if (answer.result === 'sent') run.misses = 0
    return pauseBeforeNext(run, campaign, account, answer.result === 'sent' ? between(dm.minGapMs, dm.maxGapMs) : dm.skipGapMs)
  },

  wait: async (run, campaign, account, lead) => {
    if (run.plan.ending && Date.now() >= run.plan.until) return end(run, run.plan.ending)
    if (run.plan.until) return Date.now() < run.plan.until ? rest(run) : beginLead(run, campaign, account)
    const post = run.plan.posts?.shift()
    run.markModified('plan')
    if (post) return { do: 'open', url: `https://www.instagram.com${post}`, note: { page: 'post' } }
    return { do: 'open', url: INBOX_URL, note: { page: 'messages' } }
  },
}

const pauseBeforeNext = async (run, campaign, account, ms) => {
  const { ending } = await whoIsNext(run, campaign, account)
  run.plan = ending ? { ending, until: Date.now() + Math.min(ms, LAST_WAIT_MS) } : { until: Date.now() + ms }
  return rest(run)
}

/** The gap between two messages, in pieces */
const rest = (run) => {
  const left = run.plan.until - Date.now()
  run.message = run.plan.ending ? `${run.sent} sent. Nobody is left for now, finishing` : `${run.sent} sent. The next one goes in about ${Math.max(1, Math.round(left / 60_000))} min`
  return { do: 'wait', ms: Math.max(1000, Math.min(left, MAX_WAIT_MS)), note: {} }
}

const nextSend = async (run, campaign, account, answer) => {
  const step = SEND_STEPS[run.pending?.do]
  const lead = run.lead && await Lead.findById(run.lead)
  if (!step || !lead) return beginLead(run, campaign, account)
  return step(run, campaign, account, lead, answer)
}

// ─── One step ─────────────────────────────────────────────────────────────────

const NEXT = { find: nextFind, replies: nextReplies, send: nextSend }

const decide = async (run, answer) => {
  const [campaign, account] = await Promise.all([LeadCampaign.findById(run.campaign), PlatformAccount.findById(run.account)])
  if (!campaign || !account?.isActive) return end(run, 'The campaign or its Instagram account is gone.', { isProblem: true })

  if (answer.isClosed) {
    if (run.pending?.do === 'message') await markUnclear(run.lead)
    return end(run, 'The Instagram window was closed. Start again to go on.')
  }

  // Seen before anything else. Going on after a warning is what costs an account
  // Finding leads uses public pages only. Being signed out does not matter there,
  // and a refusal there says nothing about the account
  const isPublic = run.kind === 'find'
  const problem = problemIn(isPublic && answer.warning === 'signed_out' ? { ...answer, warning: null } : answer, account.username)
  if (problem) {
    if (run.pending?.do === 'message') await markUnclear(run.lead)
    // Being signed out in this browser says nothing about the account
    if (!problem.startsWith('You are not') && !(isPublic && !answer.warning)) await health.recordFailure(account, new Error(problem))
    return end(run, problem, { isProblem: true })
  }
  if (campaign.status === 'paused' && run.kind !== 'replies' && run.pending?.do !== 'message') return end(run, 'You paused this campaign.')

  // ── The page was loaded again while a step was open ──
  if (answer.isNewPage && run.pending && run.pending.do !== 'open') {
    if (run.pending.do === 'message') {
      await markUnclear(run.lead)
      return end(run, 'The page closed while a message was being sent. Look in your Instagram messages.', { isProblem: true })
    }
    return run.pending
  }

  if (!run.pending && !isPublic) return { do: 'who' }
  if (run.pending?.do === 'who') {
    // The limits belong to one account. Working from another would go around them
    if (!answer.username) {
      logger.warn('Instagram gave no account name', { runId: run._id, status: answer.status, note: answer.note, seen: String(answer.seen).slice(0, 500) })
      return end(run, 'Instagram did not say which account is signed in. Reload Instagram, then start again.', { isProblem: true })
    }
    if (answer.username.toLowerCase() !== account.username.toLowerCase()) {
      return end(run, `This browser is signed in to Instagram as @${answer.username}, and this campaign uses @${account.username}. Switch accounts, then start again.`, { isProblem: true })
    }
    run.pending = null
  }
  const next = await NEXT[run.kind](run, campaign, account, answer)
  if (next.do === 'done' && !next.isProblem && !isPublic) await health.recordSuccess(account)
  return next
}

/**
 * The extension's only call. It sends the number of the step it is answering:
 * a late or repeated answer changes nothing.
 */
const step = async (code, { step: number, ...answer }) => {
  if (typeof code !== 'string' || !Number.isInteger(number)) throw fail('Bad request')
  const run = await LeadRun.findOneAndUpdate(
    { codeHash: hash(code), status: 'running', step: number },
    // Emptied while we think. A repeated question must never get the old step
    // again: that could be a message which has just been sent
    { $inc: { step: 1 }, $set: { lastStepAt: new Date(), pending: null } }
  )
  if (!run) {
    const known = await LeadRun.findOne({ codeHash: hash(code) })
    if (!known) throw fail('This run is over.', 404)
    if (known.status !== 'running') return { do: 'done', message: known.message, isProblem: known.isProblem, step: known.step }
    if (known.step !== number + 1) throw fail('This step was already answered.', 409)
    // Our answer got lost on the way, or is not ready yet
    if (!known.pending) return { do: 'wait', ms: 3000, step: number }
    const { note, ...task } = known.pending
    return { ...task, step: known.step }
  }
  run.step = number + 1
  let next
  try {
    next = await decide(run, answer)
  } catch (err) {
    logger.error('Lead robot stopped', { runId: run._id, step: run.pending?.do, err: err.message, stack: err.stack })
    next = await end(run, err.statusCode ? err.message : 'Something went wrong on our side, so we stopped.', { isProblem: true })
  }
  if (next.do !== 'done') {
    run.pending = next
    run.markModified('pending')
    await run.save()
  }
  const { note, ...task } = next
  return { ...task, step: run.step }
}

module.exports = {
  start, stop, status, step, confirmedIdentity, topicsOf, leadFromPosts, postedAt, ALIVE_MS, MAX_PROFILES_PER_RUN,
}
