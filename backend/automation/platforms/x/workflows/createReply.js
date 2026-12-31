const { sleep, randInt } = require('../../../utils/random')
const logger = require('../../../../src/utils/logger')
const { generateContextualReply } = require('../../../../src/services/deepseek.service')

const MAX_AGE_MS = 30 * 24 * 60 * 60_000
const DIALOG = 'div[role="dialog"]'

// ─── Warnings ─────────────────────────────────────────────────────────────────

/** The words in these errors are the ones accountHealth looks for. */
const checkpoint = () => Object.assign(
  new Error('X checkpoint: this account must confirm its identity before it can be used.'), { code: 'CHECKPOINT' }
)
const refused = (why) => Object.assign(
  new Error(`X rate limit: it refused the reply${why ? ` (${why})` : ''}.`), { code: 'ACTION_BLOCKED' }
)

/** X asking for proof of identity, or refusing the action. Both end the whole run. */
const stopIfWarned = async (page) => {
  const warning = await page.evaluate(() => {
    if (/^\/account\/(access|suspended)/.test(location.pathname)) return 'checkpoint'
    if (/^\/(login|i\/flow\/login)/.test(location.pathname)) return 'login'
    // Never the posts themselves, whose words may say any of this
    const notices = [...document.querySelectorAll('[role="dialog"], [data-testid="toast"]')]
      .filter((el) => !el.querySelector('[role="textbox"], [data-testid="tweetText"]'))
      .map((el) => el.innerText || '').join(' ')
    if (/unlock your account|account (has been|is) (temporarily )?(locked|suspended)|verify (your identity|you are human)|confirm (that )?(it'?s you|you'?re human)/i.test(notices)) return 'checkpoint'
    return /might be automated|daily limit|rate limit|try again later/i.test(notices) ? 'refused' : ''
  })
  if (warning === 'checkpoint') throw checkpoint()
  if (warning === 'login') throw new Error('X: session cookie is invalid or expired')
  if (warning) throw refused()
}

// ─── Finding posts ────────────────────────────────────────────────────────────

const searchUrl = (query) => `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=top`

const openTarget = async (page, { targetType, topic }) => {
  if (targetType === 'recent') {
    await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded', timeout: 60000 })
    // Home opens on "For you", which is full of people the user never chose
    const following = page.getByRole('tab', { name: 'Following' }).first()
    await following.click({ timeout: 25000 })
    await page.waitForFunction(() => [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].some((tab) => /Following/.test(tab.textContent)), null, { timeout: 10000 })
    await sleep(randInt(2000, 3000))
  } else {
    const query = targetType === 'account' ? `from:${topic.replace(/^@/, '')}` : topic
    await page.goto(searchUrl(query), { waitUntil: 'domcontentloaded', timeout: 60000 })
  }
  await stopIfWarned(page)
  await page.waitForSelector('article time', { timeout: 25000 })
  await sleep(randInt(1500, 3000))
}

/** Adverts have no time on them, so they are never picked up. */
const readList = (page) => page.$$eval('article', (articles) => articles.map((article) => {
  const time = article.querySelector('a[href*="/status/"] time')
  return time && { path: time.closest('a').getAttribute('href'), date: time.getAttribute('datetime') }
}).filter(Boolean))

const authorOf = (path) => (path.match(/^\/([^/]+)\/status\//)?.[1] || '').toLowerCase()

/** Addresses of posts worth opening: recent, not our own, and never answered before. */
const findPosts = async (page, { guard, self, wanted }) => {
  const seen = new Set()
  const urls = []
  for (let screen = 0; screen < 5 && urls.length < wanted; screen++) {
    if (screen) {
      await page.evaluate(() => window.scrollBy(0, 1400))
      await sleep(randInt(1500, 2500))
    }
    for (const { path, date } of await readList(page)) {
      const id = path.match(/\/status\/(\d+)/)?.[1]
      if (!id || seen.has(id)) continue
      seen.add(id)
      const url = `https://x.com${path.match(/^.*?\/status\/\d+/)[0]}`
      const isOld = date && Date.now() - new Date(date).getTime() > MAX_AGE_MS
      if (isOld || authorOf(path) === self || await guard.wasAnswered(url)) continue
      urls.push(url)
    }
  }
  return urls.slice(0, wanted)
}

// ─── One post ─────────────────────────────────────────────────────────────────

/** The page may show the posts above this one first, so it is found by its id. */
const openPost = async (page, url) => {
  const id = url.match(/\/status\/(\d+)/)[1]
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  const article = page.locator('article').filter({ has: page.locator(`a[href*="/status/${id}"] time`) }).first()
  await article.waitFor({ timeout: 20000 }).catch(async (err) => { await stopIfWarned(page); throw err })
  await sleep(randInt(1500, 3000))
  await stopIfWarned(page)

  const path = await article.locator(`a[href*="/status/${id}"]`).first().getAttribute('href')
  const words = article.locator('[data-testid="tweetText"]').first()
  const text = await words.count() ? (await words.innerText()).trim() : ''
  const all = (await page.locator('article [data-testid="tweetText"]').allInnerTexts()).map((t) => t.trim())
  return { article, author: authorOf(path), text, comments: all.slice(all.indexOf(text) + 1).slice(0, 4) }
}

/** Problems with this one post, such as replies being closed. Anything else is about the account. */
const ONLY_THIS_POST = new Set([187, 385, 433])
const NEEDS_THE_OWNER = new Set([64, 326])

/** X answered no, so nothing went out and the log must not show it. */
const unsent = (err) => Object.assign(err, { isUnsent: true })

const readAnswer = async (response) => {
  if (response.status() === 429) throw unsent(refused('429'))
  const body = await response.json().catch(() => null)
  const id = body?.data?.create_tweet?.tweet_results?.result?.rest_id || body?.data?.notetweet_create?.tweet_results?.result?.rest_id
  if (id) return { outcome: 'confirmed', replyUrl: `https://x.com/i/status/${id}` }
  const error = body?.errors?.[0]
  if (!error) return { outcome: 'sent' }
  const code = error.code ?? error.extensions?.code
  logger.warn('X: the reply was not accepted', { code, message: error.message })
  if (NEEDS_THE_OWNER.has(code)) throw unsent(checkpoint())
  if (ONLY_THIS_POST.has(code)) return { outcome: 'failed' }
  throw unsent(refused(code))
}

/**
 * "failed" only when nothing was sent. X's own answer decides, because the reply
 * box closes in the same way whether or not the reply was accepted.
 */
const sendReply = async (page, article, text) => {
  try {
    await article.locator('button[data-testid="reply"]').first().click({ timeout: 8000 })
    const box = page.locator(`${DIALOG} div[role="textbox"]`).first()
    await box.waitFor({ timeout: 10000 })
    await sleep(randInt(800, 1500))
    await box.fill(text)
    await sleep(randInt(1000, 1800))
    await page.waitForFunction((selector) => {
      const button = document.querySelector(selector)
      return button && !button.disabled && button.getAttribute('aria-disabled') !== 'true'
    }, `${DIALOG} button[data-testid="tweetButton"]`, { timeout: 8000 })
  } catch (err) {
    logger.warn('X: could not write the reply, nothing was sent', { err: err.message })
    return { outcome: 'failed' }
  }

  const answer = page.waitForResponse((r) => /\/graphql\/[^/]+\/Create(Note)?Tweet/.test(r.url()), { timeout: 20000 }).catch(() => null)
  // By force, because a list of suggested names may lie over the button. An error
  // here does not prove that nothing was sent, so the post stays claimed.
  await page.locator(`${DIALOG} button[data-testid="tweetButton"]`).first().click({ force: true, timeout: 8000 })
    .catch((err) => logger.warn('X: unsure whether the reply was sent', { err: err.message }))
  const response = await answer
  if (response) return readAnswer(response)
  await stopIfWarned(page)
  return { outcome: 'sent' }
}

// ─── The run ──────────────────────────────────────────────────────────────────

/**
 * Reply to a few posts that match what the user chose.
 * targetType: 'topic' | 'hashtag' | 'account' | 'recent' (people they follow) | 'post' (postUrl)
 */
const replyToPosts = async (page, { targetType = 'topic', topic, postUrl, username, tone, brandVoice, repeatCount = 1, delayBetween = 15000, guard }) => {
  // Without it nothing would stop the same person being answered again and again
  if (!guard) throw new Error('X: replying needs its limits')

  const self = String(username || '').replace(/^@/, '').toLowerCase()
  const count = targetType === 'post' ? 1 : Math.min(repeatCount, await guard.left())
  let urls = [postUrl]
  if (targetType !== 'post') {
    await openTarget(page, { targetType, topic })
    // Some posts are left alone on purpose, so have others ready
    urls = await findPosts(page, { guard, self, wanted: count * 3 })
  }
  logger.info(`X: ${urls.length} post(s) to look at, replying to up to ${count}`)

  const sent = []
  for (const url of urls) {
    if (sent.length >= count) break
    try {
      const { article, author, text, comments } = await openPost(page, url)
      if (author === self || !text) { logger.info('X: our own post or one without words, leaving it alone', { url }); continue }

      // No AI means no reply. The same stock line under several strangers' posts
      // reads as spam and gets accounts restricted.
      const reply = await generateContextualReply({ tweetText: text, tone, comments, brandVoice, platform: 'x', previous: sent })
      if (!reply) { logger.info('X: leaving this post alone', { url }); continue }
      if (!(await guard.claim(url, reply))) { logger.info('X: answered before, our own, or the daily limit is reached', { url }); continue }

      const { outcome, replyUrl } = await sendReply(page, article, reply)
      if (outcome === 'failed') { await guard.release(url); continue }
      await guard.confirm(url, { isConfirmed: outcome === 'confirmed', replyUrl })
      sent.push(reply)
      logger.info(`X: reply ${sent.length}/${count} ${outcome}`, { url })
      if (sent.length < count) await sleep(delayBetween + randInt(0, 5000))
    } catch (err) {
      if (err.isUnsent) await guard.release(url)
      if (err.code === 'CHECKPOINT' || err.code === 'ACTION_BLOCKED' || /cookie is invalid/.test(err.message)) throw err
      logger.warn('X: could not reply to this post', { url, err: err.message })
      await sleep(randInt(1500, 2500))
    }
  }

  logger.info(`X: finished with ${sent.length} replies`)
  return { postId: null, engaged: sent.length }
}

module.exports = { replyToPosts, checkpoint }
