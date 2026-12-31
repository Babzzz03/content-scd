const Post = require('../models/Post')
const logger = require('../utils/logger')

/**
 * Deal with posts a crash left as "publishing". Called once at startup, before
 * Agenda. Only a post that was never submitted may be sent again. For the rest
 * nobody can tell from here whether it went out, so the user is asked to check.
 *
 * Posts with a publishKey are left out: checkDirectPosts can ask what happened.
 * So are those in the customer's own browser, which goes on without us.
 */
const recoverStuckPosts = async () => {
  const { maybeLive } = require('../services/posting.service')

  const submitted = await Post.find({ status: 'publishing', publishKey: null, handover: null, submittedAt: { $ne: null } })
  for (const post of submitted) {
    post.status = 'failed'
    post.automationError = maybeLive(post.platform)
    await post.save()
  }

  const retryDisabled = process.env.DISABLE_AUTO_RETRY === 'true'
  const { modifiedCount } = await Post.updateMany(
    { status: 'publishing', publishKey: null, handover: null, submittedAt: null },
    retryDisabled
      ? { status: 'failed', automationError: 'Posting was interrupted before it was sent. Try again.' }
      : { status: 'scheduled' }
  )
  if (submitted.length || modifiedCount) {
    logger.info('Recovered interrupted posts', { needChecking: submitted.length, [retryDisabled ? 'failed' : 'rescheduled']: modifiedCount })
  }
}

/**
 * Reset campaigns left mid-flight by a crash, restart, or pause.
 *
 * Progress phase is only moved to a terminal state on the success and error
 * paths, so an interrupted run leaves it reading "collecting" forever and the
 * UI spins on a campaign that stopped days ago. Posts already had this
 * recovery; campaigns did not.
 */
const recoverStuckCampaigns = async () => {
  const LeadCampaign = require('../models/LeadCampaign')
  const IN_FLIGHT = ['planning', 'collecting', 'enriching', 'saving', 'drafting']

  // A campaign is genuinely still running only if a job is about to pick it up
  const stuck = await LeadCampaign.find({
    'progress.phase': { $in: IN_FLIGHT },
    $or: [{ continuesAt: null }, { continuesAt: { $lt: new Date() } }],
  })

  let fixed = 0
  for (const c of stuck) {
    const done = c.stats.qualified >= c.targetLeadCount
    c.progress.phase = done ? 'done' : 'idle'
    c.progress.message = done
      ? `${c.stats.qualified} of ${c.targetLeadCount} found`
      : 'Stopped before finishing'
    c.progress.detail = done ? '' : 'The previous run was interrupted. Run it again to continue.'
    c.progress.updatedAt = new Date()
    if (c.status === 'discovering') c.status = done ? 'ready' : 'ready'
    await c.save()
    fixed++
  }

  if (fixed) logger.info(`Recovered ${fixed} interrupted campaign(s)`)
}

module.exports = { recoverStuckPosts, recoverStuckCampaigns }
