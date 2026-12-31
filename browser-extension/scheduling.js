// Puts one post in the platform's own scheduler, in a tab the customer can see.
// After that the platform sends it by itself, even when this computer is off.
// Without a time, the post goes out at once.
//
// Four answers are possible, and mixing them up would post something twice:
//   held     the platform has it, and sends it later
//   posted   it is out
//   failed   it certainly does not
//   unclear  the last button was pressed, but we did not see how it ended

const COMPOSERS = {
  x: { url: "https://x.com/compose/post", file: "schedulers/x.js" },
  linkedin: { url: "https://www.linkedin.com/feed/?shareActive=true", file: "schedulers/linkedin.js" },
}

const LOAD_LIMIT = 45_000
/** Enough for a video on slow internet. PostFlow's page and server both wait a little longer */
const TIME_LIMIT = 10 * 60_000
/** A post must never come due while it is still being filled in */
const limitFor = (at) => (at ? Math.min(TIME_LIMIT, new Date(at) - Date.now() - 60_000) : TIME_LIMIT)

/** One post at a time: { tabId, isPressed, isOver } */
let run = null

const failed = (reason, detail) => ({ state: "failed", reason, detail })

const isLoaded = async (tabId, url) => {
  const { origin } = new URL(url)
  const end = Date.now() + LOAD_LIMIT
  while (Date.now() < end) {
    const tab = await chrome.tabs.get(tabId)
    if (tab.status === "complete" && tab.url?.startsWith(origin)) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

const fillIn = async (platform, post, current) => {
  const { url, file } = COMPOSERS[platform]
  if (!(await isLoaded(current.tabId, url))) return failed("not_loaded")
  const target = { tabId: current.tabId }
  try {
    await chrome.scripting.executeScript({ target, files: ["schedulers/page.js", file] })
  } catch (err) {
    // Still open means Chrome is showing its own "no connection" page there
    await chrome.tabs.get(current.tabId)
    return failed("not_loaded", err.message)
  }
  const [{ result }] = await chrome.scripting.executeScript({ target, func: (p) => globalThis.postflowSchedule(p), args: [post] })
  return result ?? failed("page_left")
}

const isPicture = (url) => typeof url === "string" && url.startsWith("https://res.cloudinary.com/")

/** Posting at once and threads exist on X only */
const isValid = ({ platform, post }) =>
  Object.hasOwn(COMPOSERS, platform) && Array.isArray(post?.parts) && post.parts.length > 0 &&
  post.parts.every((p) => typeof p?.text === "string" && p.text.trim() !== "" && Array.isArray(p.mediaUrls) && p.mediaUrls.every(isPicture)) &&
  typeof post.username === "string" && (post.at === null ? platform === "x" : new Date(post.at) > new Date()) &&
  (post.parts.length === 1 || platform === "x")

const schedule = async (message, postflowTab) => {
  if (!isValid(message)) return failed("bad_request")
  if (run) return failed("busy")
  const current = run = { tabId: null, isPressed: false, isOver: false }
  // Chrome puts a quiet extension to sleep after 30 seconds. Any call resets that
  const awake = setInterval(chrome.runtime.getPlatformInfo, 20_000)
  let result
  let timer
  try {
    current.tabId = (await chrome.tabs.create({ url: COMPOSERS[message.platform].url, active: true, openerTabId: postflowTab.id })).id
    const timeUp = new Promise((resolve) => { timer = setTimeout(resolve, limitFor(message.post.at), failed("too_slow")) })
    result = await Promise.race([fillIn(message.platform, message.post, current), timeUp])
  } catch (err) {
    // The tab was closed, or moved on to another page
    result = failed("page_left", err.message)
  } finally {
    clearTimeout(timer)
    clearInterval(awake)
    // Set in the same step as reading isPressed, so a late press is refused
    current.isOver = true
    run = null
  }
  if (result.state === "failed" && current.isPressed) result = { state: "unclear" }

  // Left open when the customer has something to do or to see there. A half
  // filled composer is closed, or it could still be posted by hand later
  const needsThem = result.state === "unclear" || ["signed_out", "check_needed", "wrong_account"].includes(result.reason)
  if (!needsThem && current.tabId) {
    await chrome.tabs.remove(current.tabId).catch(() => { /* already closed */ })
    await chrome.tabs.update(postflowTab.id, { active: true }).catch(() => { /* PostFlow was closed */ })
  }
  return result
}

/** The page asks this right before the last press */
const allowPress = (sender) => {
  const isCurrent = run && !run.isOver && sender.tab?.id === run.tabId
  if (isCurrent) run.isPressed = true
  return { go: Boolean(isCurrent) }
}
