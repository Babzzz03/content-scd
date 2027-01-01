/**
 * The lead robot, working in the customer's own Chrome through the extension.
 *
 * It finds leads and does nothing else. It reads the pages that Instagram shows to
 * everybody, without the customer's account. Messages are sent by hand, see
 * leadMessages.service.js
 *
 * The extension is only the hands. It asks "what now?", does that one thing on
 * instagram.com, and reports what it saw. Every limit, filter and decision is made
 * here, where it cannot be skipped.
 *
 * Steps it can be given:
 *   get {path}          read the posts on a public page, without the account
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
const leadGen = require('./leadGen.service')
const { passesHardFilters } = require('./leadScoring.service')
const { OUTREACH } = require('../config/constants')
const logger = require('../utils/logger')

const { discovery } = OUTREACH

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

const closeOldRuns = async (accountIds) => {
  for (const run of await LeadRun.find({ account: { $in: accountIds }, kind: 'find', status: 'running' })) {
    if (isAlive(run)) throw fail('Your Instagram window is already working. Wait until it is done, or press Stop first.', 409)
    await end(run, 'The Instagram window was closed.', { isProblem: true })
  }
}

const start = async (user, campaignId) => {
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: user._id, source: { $ne: 'google_maps' } })
  if (!campaign) throw fail('Campaign not found', 404)
  if (campaign.status === 'paused') throw fail('This campaign is paused. Press Resume first.')

  const account = await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: user._id, isActive: true })
  if (!account) throw fail('The Instagram account of this campaign is no longer connected. Connect it in Settings.')
  const siblings = await health.findSiblings('instagram', account.username)
  await closeOldRuns(siblings.map((a) => a._id))

  const gate = health.canRun(account, { kind: 'discovery', siblings, isOwnBrowser: true })
  if (!gate.ok) throw fail(gate.reason, 409)

  await user.resetUsageIfNeeded()
  if (leadGen.leadsWanted(campaign, user) <= 0) throw fail('This campaign already has the number of leads you asked for.')
  const last = await lastPlan(campaign)
  if (last?.isUsedUp && Date.now() - last.at < SEARCH_AGAIN_MS) throw fail('This search was finished just now. Add a niche or a location, or try again in an hour.')

  const code = crypto.randomBytes(32).toString('hex')
  const run = await LeadRun.create({
    user: user._id, account: account._id, campaign: campaign._id, codeHash: hash(code), message: 'Opening Instagram',
  })
  // Left behind by the old robot on the server, which wrote its state here
  const isStale = ['draft', 'discovering', 'error'].includes(campaign.status)
  await LeadCampaign.updateOne({ _id: campaign._id }, { lastError: null, ...(isStale && { status: 'ready' }) })
  return { run, code }
}

const stop = async (userId, runId, message = 'Stopped by you.') => {
  const run = await LeadRun.findOne({ _id: runId, user: userId, status: 'running' })
  if (!run) return
  await end(run, message)
}

/** The latest run of a campaign, and whether its account is in trouble. */
const status = async (userId, campaignId) => {
  const campaign = await LeadCampaign.findOne({ _id: campaignId, user: userId })
  if (!campaign) throw fail('Campaign not found', 404)
  const account = await PlatformAccount.findOne({ _id: campaign.platformAccountId, user: userId })
  const siblings = account ? await health.findSiblings('instagram', account.username) : []
  return {
    run: await latest(userId, campaignId),
    account: account && { username: account.username, needsConfirming: health.worstHealth(siblings).health === 'checkpointed' },
  }
}

const latest = async (userId, campaignId) => {
  const run = await LeadRun.findOne({ user: userId, campaign: campaignId, kind: 'find' }).sort({ createdAt: -1 })
    .select('status message isProblem checked found lastStepAt createdAt')
  if (!run) return null
  const hasStopped = run.status === 'running' && !isAlive(run)
  return {
    id: run._id, checked: run.checked, found: run.found, createdAt: run.createdAt,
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

/** Words that recordFailure knows. A warning ends the run. */
const problemIn = ({ warning, status }) => {
  if (warning === 'checkpoint') return 'Instagram checkpoint: confirm that it is you in the Instagram window. Nothing runs until you have.'
  if (warning === 'blocked' || status === 429) return 'Instagram rate limit: it asked us to slow down, so we stopped.'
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

const nextFind = async (run, campaign, answer) => {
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

// ─── One step ─────────────────────────────────────────────────────────────────

const decide = async (run, answer) => {
  const [campaign, account] = await Promise.all([LeadCampaign.findById(run.campaign), PlatformAccount.findById(run.account)])
  if (!campaign || !account?.isActive) return end(run, 'The campaign or its Instagram account is gone.', { isProblem: true })
  if (answer.isClosed) return end(run, 'The Instagram window was closed. Start again to go on.')

  // Seen before anything else. Going on after a warning is what costs an account
  const problem = problemIn(answer)
  if (problem) {
    // A public page that refuses us says nothing about the account. A warning on screen does
    if (answer.warning) await health.recordFailure(account, new Error(problem))
    return end(run, problem, { isProblem: true })
  }
  if (campaign.status === 'paused') return end(run, 'You paused this campaign.')
  // The page was loaded again while a step was open
  if (answer.isNewPage && run.pending) return run.pending
  return nextFind(run, campaign, answer)
}

/**
 * The extension's only call. It sends the number of the step it is answering:
 * a late or repeated answer changes nothing.
 */
const step = async (code, { step: number, ...answer }) => {
  if (typeof code !== 'string' || !Number.isInteger(number)) throw fail('Bad request')
  const run = await LeadRun.findOneAndUpdate(
    { codeHash: hash(code), kind: 'find', status: 'running', step: number },
    // Emptied while we think, so a repeated question never gets the old step again
    { $inc: { step: 1 }, $set: { lastStepAt: new Date(), pending: null } }
  )
  if (!run) {
    const known = await LeadRun.findOne({ codeHash: hash(code), kind: 'find' })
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
