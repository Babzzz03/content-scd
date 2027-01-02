/**
 * Comment to DM: somebody writes a keyword under the customer's own Instagram post
 * and gets a message at once.
 *
 * This is the only message PostFlow sends by itself, and it is allowed: it goes out
 * on Instagram's official route, through the connection the customer signed in with,
 * and only to somebody who just asked for it. Leads are strangers and never get one,
 * see leadMessages.service.js.
 *
 * The rules live at the provider, which watches the comments and sends. They are read
 * from there every time, so there is no second copy here that could say something else.
 */
const crypto = require('crypto')
const keys = require('./socialKeys.service')
const Post = require('../models/Post')
const PlatformAccount = require('../models/PlatformAccount')
const User = require('../models/User')
const { alertOwner } = require('./alert.service')
const logger = require('../utils/logger')

const MAX_RULES = 20
const MAX_KEYWORDS = 10
const MAX_KEYWORD = 40
/** Instagram's limits. A message with a button has less room */
const MAX_MESSAGE = 1000
const MAX_MESSAGE_WITH_LINK = 640
const MAX_LINK_TITLE = 20
const MAX_REPLIES = 5
const MAX_REPLY = 300
const POST_CHOICES = 30

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

// ─── What the customer filled in ──────────────────────────────────────────────

const clean = (value) => String(value ?? '').trim()

const readKeywords = (value) => {
  const words = (Array.isArray(value) ? value : []).map((w) => clean(w).replace(/^["'#]+|["']+$/g, '').replace(/\s+/g, ' ').toLowerCase())
  const keywords = [...new Set(words.filter(Boolean))]
  // Without one, every comment would be answered, also the angry ones
  if (!keywords.length) throw fail('Add at least one keyword.', 400)
  if (keywords.length > MAX_KEYWORDS) throw fail(`Use ${MAX_KEYWORDS} keywords at most.`, 400)
  if (keywords.some((w) => w.length > MAX_KEYWORD)) throw fail(`Keep each keyword under ${MAX_KEYWORD} characters.`, 400)
  return keywords
}

const readLink = (value) => {
  const text = clean(value)
  if (!text) return ''
  let url = null
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch { /* said below */ }
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) throw fail('That link does not look right. It should be like https://yourshop.com/prices', 400)
  return url.href
}

const readRule = (input = {}) => {
  const link = readLink(input.link)
  const message = clean(input.message)
  const max = link ? MAX_MESSAGE_WITH_LINK : MAX_MESSAGE
  if (!message) throw fail('Write the message people will get.', 400)
  if (message.length > max) throw fail(`Keep the message under ${max} characters${link ? ' when it has a link' : ''}.`, 400)
  const linkTitle = link ? clean(input.linkTitle) || 'Open link' : ''
  if (linkTitle.length > MAX_LINK_TITLE) throw fail(`Keep the words on the button under ${MAX_LINK_TITLE} characters.`, 400)
  const replies = [...new Set((Array.isArray(input.replies) ? input.replies : []).map(clean).filter(Boolean))]
  if (replies.length > MAX_REPLIES) throw fail(`Use ${MAX_REPLIES} public answers at most.`, 400)
  if (replies.some((r) => r.length > MAX_REPLY)) throw fail(`Keep each public answer under ${MAX_REPLY} characters.`, 400)
  return { keywords: readKeywords(input.keywords), message, link, linkTitle, replies }
}

// ─── The connection ───────────────────────────────────────────────────────────

const RECONNECT = 'Your Instagram connection has ended. Reconnect it in Settings, then try again.'

const findAccount = (userId) => PlatformAccount.findOne({
  user: userId, platform: 'instagram', isActive: true, externalAccountId: { $ne: null },
})

/** Null when Instagram is not connected by signing in, which is the only way this works. */
const open = async (user) => {
  const account = user.socialProfileId ? await findAccount(user._id) : null
  const provider = account && await keys.clientFor(user._id)
  return provider ? { provider, account, scope: { profileId: user.socialProfileId, accountId: account.externalAccountId } } : null
}

const openForChange = async (user) => {
  const connection = await open(user)
  if (!connection) throw fail('Connect Instagram in Settings by signing in there first.', 409)
  if (connection.account.needsReconnect) throw fail(RECONNECT, 409)
  return connection
}

const isTheirs = (rule, { profileId, accountId }) => rule.ownerId === profileId && rule.accountId === accountId

const listTheirs = async ({ provider, scope }) => {
  const rules = await provider.listRules(scope)
  if (rules.some((rule) => !isTheirs(rule, scope))) throw new Error('Zernio returned a rule of another customer')
  return rules
}

/** Looked at before every change, because the id comes from the browser. */
const findRule = async ({ provider, scope }, id) => {
  const rule = await provider.getRule(id).catch((err) => {
    if (![400, 404].includes(err.httpStatus)) throw err
  })
  if (!rule || !isTheirs(rule, scope)) throw fail('That rule is no longer there.', 404)
  return rule
}

// ─── When the provider says no ────────────────────────────────────────────────

const OUR_PROBLEM = {
  inbox_required: 'The Zernio workspace has no inbox access.',
  insufficient_permissions: 'The Zernio key has no "messages" permission. Create one with full access.',
  automation_runs_allowance_exceeded: 'The 2,000 free messages of this month are used up. They start again on the 1st, or add a card at Zernio.',
}

/** Turns what they answered into words for the customer. Errors we worded ourselves pass through. */
const explain = async (err, account) => {
  if (err.statusCode) throw err
  if (OUR_PROBLEM[err.code]) {
    alertOwner('Comment to DM does not work', OUR_PROBLEM[err.code])
    throw Object.assign(fail('Automatic messages are paused for a short while. Please try again later.', 502), { cause: err })
  }
  if (['account_disconnected', 'reconnect_required'].includes(err.code)) {
    await PlatformAccount.updateOne({ _id: account._id }, { needsReconnect: true })
    throw fail(RECONNECT, 409)
  }
  if (err.code === 'automation_stale') throw fail('This rule was changed in another window. Close this and open it again.', 409)
  if (err.code === 'invalid_resource_state') throw fail('This post already has a rule that is on. Change that one, or switch it off first.', 409)
  throw err
}

const withConnection = async (user, work) => {
  const connection = await openForChange(user)
  try {
    return await work(connection)
  } catch (err) {
    return explain(err, connection.account)
  }
}

// ─── Which post ───────────────────────────────────────────────────────────────

const POST_FIELDS = 'content postUrl publishedAt platformPostId externalPostId'

const postsOf = (userId, account) => ({
  user: userId, platformAccountId: account._id, platform: 'instagram', status: 'published',
  // Nobody can comment on a story
  postType: { $ne: 'story' },
  $or: [{ platformPostId: { $ne: null } }, { externalPostId: { $ne: null } }],
})

const toPublicPost = (post) => ({ _id: post._id, text: post.content.slice(0, 120), url: post.postUrl, publishedAt: post.publishedAt })

const findTarget = async (user, account, postId) => {
  if (!postId) return {}
  const post = await Post.findOne({ ...postsOf(user._id, account), _id: postId }).select(POST_FIELDS)
  if (!post) throw fail('Choose a post that is on Instagram already.', 400)
  return { platformPostId: post.platformPostId, postId: post.externalPostId, postText: post.content }
}

/** A rule that waited for its post knows both names of it, others only one. */
const isSamePost = (a, b) =>
  Boolean((a.platformPostId && a.platformPostId === b.platformPostId) || (a.postId && a.postId === b.postId))

const isForEveryPost = (rule) => !rule.platformPostId && !rule.postId

/** Two rules for every post with one word in common would both want to answer. */
const refuseOverlap = (rules, { keywords, platformPostId, postId }, ownId = null) => {
  if (platformPostId || postId) return
  const others = rules.filter((r) => r.id !== ownId && r.isOn && isForEveryPost(r)).flatMap((r) => r.keywords)
  const double = keywords.find((word) => others.includes(word))
  if (double) throw fail(`You already have a rule for "${double}" on every post. Change that one, or use another keyword.`, 409)
}

// ─── For the customer ─────────────────────────────────────────────────────────

const toPublic = (rule, posts) => {
  const post = posts.find((p) => isSamePost(rule, { platformPostId: p.platformPostId, postId: p.externalPostId }))
  const { id, version, isOn, keywords, message, link, linkTitle, replies, stats, createdAt } = rule
  return {
    id, version, isOn, keywords, message, link, linkTitle, replies, stats, createdAt,
    isForEveryPost: isForEveryPost(rule),
    post: post ? toPublicPost(post) : null,
  }
}

const list = async (user) => {
  const connection = await open(user)
  if (!connection) return { isConnected: false, canConnect: keys.isEntitled(user), needsReconnect: false, rules: [], posts: [] }
  const { account } = connection
  const rules = await listTheirs(connection).catch((err) => explain(err, account))
  const ids = (field) => rules.map((r) => r[field]).filter(Boolean)
  const mine = postsOf(user._id, account)
  const [recent, used] = await Promise.all([
    Post.find(mine).sort({ publishedAt: -1 }).limit(POST_CHOICES).select(POST_FIELDS).lean(),
    // A rule may be for a post that is too old for the list above
    Post.find({ ...mine, $or: [{ platformPostId: { $in: ids('platformPostId') } }, { externalPostId: { $in: ids('postId') } }] }).select(POST_FIELDS).lean(),
  ])
  return {
    isConnected: true,
    canConnect: true,
    needsReconnect: account.needsReconnect,
    rules: rules.map((rule) => toPublic(rule, [...recent, ...used])),
    posts: recent.map(toPublicPost),
  }
}

const nameOf = ({ keywords }, target) => `${keywords[0]} (${isForEveryPost(target) ? 'every post' : 'one post'})`

/**
 * On from the moment it is made. formId is the browser's name for the open form, so
 * pressing the button again after a lost answer finds the same rule.
 */
const create = (user, { formId, postId, ...input }) => {
  const rule = readRule(input)
  return withConnection(user, async (connection) => {
    const target = await findTarget(user, connection.account, postId)
    const content = { ...rule, ...target }
    const key = crypto.createHash('sha256').update(JSON.stringify([String(user._id), clean(formId), content])).digest('hex')
    const rules = await listTheirs(connection)
    // Made a moment ago, and only the answer got lost
    const twin = rules.find((r) => r.isOn && r.message === rule.message && String(r.keywords) === String(rule.keywords) &&
      (isForEveryPost(content) ? isForEveryPost(r) : isSamePost(r, content)))
    if (twin) return twin.id
    refuseOverlap(rules, content)
    if (rules.length >= MAX_RULES) throw fail(`You can have ${MAX_RULES} rules. Delete one you no longer need.`, 409)
    const made = await connection.provider.createRule({ key, name: nameOf(rule, target), ...connection.scope, ...content })
    logger.info('Comment to DM rule made', { userId: user._id, ruleId: made.id })
    return made.id
  })
}

const update = (user, id, { version, postId, ...input }) => {
  const rule = readRule(input)
  return withConnection(user, async (connection) => {
    const current = await findRule(connection, id)
    // "keep" is a rule for a post that our own list does not know, so it cannot be chosen again
    const target = postId === 'keep'
      ? { platformPostId: current.platformPostId, postId: current.postId }
      : await findTarget(user, connection.account, postId)
    const content = { ...rule, ...target }
    if (current.isOn) refuseOverlap(await listTheirs(connection), content, id)
    await connection.provider.updateRule(id, { version: clean(version) || current.version, name: nameOf(rule, target), ...connection.scope, ...content })
  })
}

const setOn = (user, id, isOn) => withConnection(user, async (connection) => {
  const rule = await findRule(connection, id)
  if (rule.isOn === isOn) return
  if (isOn) refuseOverlap(await listTheirs(connection), rule, id)
  await connection.provider.switchRule(id, isOn)
})

/** Also with an ended connection: deleting a rule must always be possible. */
const remove = async (user, id) => {
  const connection = await open(user)
  if (!connection) throw fail('Connect Instagram in Settings by signing in there first.', 409)
  try {
    await findRule(connection, id)
    await connection.provider.removeRule(id)
  } catch (err) {
    await explain(err, connection.account)
  }
}

const runs = (user, id) => withConnection(user, async (connection) => {
  await findRule(connection, id)
  return connection.provider.listRuleRuns(id)
})

// ─── Ending ───────────────────────────────────────────────────────────────────

/**
 * Before the account is disconnected, so the rules do not come back to life when it
 * is connected again. Never in the way of disconnecting, which stops them as well.
 */
const removeAll = async (account, provider) => {
  if (account.platform !== 'instagram') return
  try {
    const profileId = (await User.findById(account.user).select('socialProfileId'))?.socialProfileId
    if (!profileId) return
    const connection = { provider, scope: { profileId, accountId: account.externalAccountId } }
    for (const rule of await listTheirs(connection)) await provider.removeRule(rule.id)
  } catch (err) {
    logger.warn('Comment to DM rules not removed before disconnecting', { userId: account.user, code: err.code, err: err.message })
  }
}

/** For a suspended customer. Returns false when something may still be running. */
const pauseAll = async (userId) => {
  try {
    const user = await User.findById(userId).select('socialProfileId')
    const connection = user && await open(user)
    if (!connection) return true
    for (const rule of await listTheirs(connection)) {
      if (rule.isOn) await connection.provider.switchRule(rule.id, false)
    }
    return true
  } catch (err) {
    logger.warn('Comment to DM of a suspended customer not stopped yet', { userId, code: err.code, err: err.message })
    return false
  }
}

module.exports = { list, create, update, setOn, remove, runs, removeAll, pauseAll, readRule, findAccount }
