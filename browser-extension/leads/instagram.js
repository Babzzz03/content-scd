// The hands of the lead robot, inside instagram.com. Does the one step it is
// given and reports back, until it hears "done". Loaded after schedulers/page.js
// and the other two readers/instagram-*.js.
//
// It can only read the few pages below. It opens a conversation only with somebody
// PostFlow named, and of that one only their last message leaves this computer.

const readData = async (path) => {
  try {
    const res = await fetch(`https://www.instagram.com${path}`, {
      headers: { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest", Accept: "application/json" },
      credentials: "include",
      signal: AbortSignal.timeout(30_000),
    })
    // Signed out, Instagram answers with its login page and calls that a success
    if (new URL(res.url).pathname.startsWith("/accounts/login")) return { status: res.status, json: null, note: "login_required" }
    // A refusal is often a web page instead of data
    const json = await res.json().catch(() => null)
    return { status: res.status, json: res.ok ? json : null, note: res.ok ? (json ? "" : "no data") : String(json?.message ?? "") }
  } catch (err) {
    return { status: 0, json: null, note: err.message }
  }
}

// ─── What Instagram is telling us ─────────────────────────────────────────────

const findWarning = () => {
  const dialogs = all('[role="dialog"]').map((d) => d.innerText).join(" ")
  if (/^\/(challenge|accounts\/suspended)/.test(location.pathname) || /confirm that it'?s you|we need to confirm|help us confirm/i.test(`${document.title} ${dialogs}`)) return "checkpoint"
  if (/try again later|we (restrict|limit) (certain|how often)|action (was )?blocked|temporarily blocked/i.test(dialogs)) return "blocked"
  // By its type: Instagram has renamed this box before
  if (/^\/accounts\/login/.test(location.pathname) || first('input[type="password"]')) return "signed_out"
  return null
}

const dismissDialogs = () => {
  const later = all('[role="dialog"] button, [role="dialog"] [role="button"]').find((b) => /^not now$/i.test(b.innerText.trim()))
  later?.click()
}

const describePage = async () => {
  // Built in stages. The menu comes first, so wait for something inside the page
  await waitFor(() => findWarning() || first('main a[href], main [role="textbox"], main svg'), { seconds: 20 }).catch(() => null)
  const isMissing = /sorry, this page isn'?t available|profile isn'?t available/i.test(document.body.innerText)
  const posts = await waitFor(() => isMissing || [...document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]')].map((a) => a.getAttribute("href")), { seconds: 1 })
  return { isMissing, posts: Array.isArray(posts) ? posts.slice(0, 6) : [], url: location.href }
}

// ─── Writing to somebody ──────────────────────────────────────────────────────

const COMPOSER = [
  'div[role="textbox"][contenteditable="true"][aria-label*="Message" i]',
  'main div[role="textbox"][contenteditable="true"]',
].join(", ")

const buttonOf = (el) => el?.closest('button, [role="button"]')
const byLabel = (pattern, root = document) => all('button, [role="button"]', root).find((b) => pattern.test(b.innerText.trim()) && !isOff(b))

/** The part with the messages: the largest box above the message field that can scroll */
const findMessageArea = () => {
  const box = first(COMPOSER)
  const main = box?.closest("main")
  if (!main) return null
  const field = box.getBoundingClientRect()
  return all("div", main)
    .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && !el.contains(box))
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    // The list of other conversations scrolls too, but stands beside the field
    .filter(({ rect }) => rect.height > 150 && rect.left <= field.left && rect.right >= field.right)
    .sort((a, b) => b.rect.height * b.rect.width - a.rect.height * a.rect.width)[0]?.el ?? null
}

const hasName = (root, username, isInside = () => true) => {
  const name = username.toLowerCase()
  return all("a[href]", root).some((a) => a.getAttribute("href").toLowerCase() === `/${name}/` && isInside(a))
    // The whole name. "sam" is not "sam.shop"
    || all("span, div, h1, h2", root).some((el) => !el.children.length && el.textContent.toLowerCase().split(/[^\w.]+/).includes(name) && isInside(el))
}

/** Is the open conversation the one with this person? The list beside it also holds names */
const isWith = (username) => {
  const area = findMessageArea()
  if (!area || !/^\/direct\/t\//.test(location.pathname)) return false
  const { left } = area.getBoundingClientRect()
  return hasName(area.closest("main"), username, (el) => el.getBoundingClientRect().left >= left)
}

/**
 * Who said what, by where it stands: ours on the right, theirs on the left. Dates
 * and the card with their profile are in the middle. Counting texts instead once
 * took that card for a conversation, with everybody.
 */
const messagesIn = (area) => {
  const { left, right, width } = area.getBoundingClientRect()
  const isText = (el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
  const sideOf = (rect) => {
    const lean = (rect.left - left - (right - rect.right)) / width
    if (Math.abs(lean) > 0.12) return lean < 0 ? "theirs" : "ours"
    // Nearly as wide as the conversation: a message, but it could be from either
    return Math.abs(lean) > 0.02 && rect.width > width / 2 ? "unsure" : "middle"
  }
  return all("*", area)
    .filter((el) => isText(el) || (/^(IMG|VIDEO|CANVAS)$/.test(el.tagName) && el.getBoundingClientRect().height >= 60))
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    // Hints for screen readers are one pixel large
    .filter(({ rect }) => rect.width > 4 && rect.height > 4)
    .map(({ el, rect }) => ({ top: rect.top, side: sideOf(rect), text: (el.closest('[dir="auto"]') ?? el).innerText?.trim() ?? "" }))
    .filter(({ side }) => side !== "middle")
    .sort((a, b) => a.top - b.top)
}

const theirsIn = (area) => messagesIn(area).filter((m) => m.side === "theirs")

/** Many profiles have no Message button, so this goes through "New message", which works for everyone. */
const openConversation = async (username) => {
  dismissDialogs()
  const pencil = await waitFor(() => buttonOf(document.querySelector('svg[aria-label="New message" i]')), { step: "the New message button", seconds: 25 })
  pencil.click()
  const dialog = () => all('[role="dialog"]').at(-1)
  // Only this name. The inbox has a search box of its own, earlier in the page
  const box = await waitFor(() => dialog()?.querySelector('input[name="queryBox"]'), { step: "the name box" })
  setValue(box, username)

  const findRow = () => all('[role="button"], [role="option"], label', dialog())
    .find((row) => row.innerText.split("\n").some((line) => line.trim().toLowerCase() === username.toLowerCase()))
  const row = await waitFor(findRow, { seconds: 25 }).catch(() => null)
  if (!row) {
    buttonOf(dialog()?.querySelector('svg[aria-label="Close" i]'))?.click()
    return false
  }
  row.click()
  const chat = await waitFor(() => byLabel(/^(chat|next)$/i, dialog()), { seconds: 10 }).catch(() => null)
  if (!chat) return false
  chat.click()

  await waitFor(() => /^\/direct\/t\//.test(location.pathname) && first(COMPOSER), { step: "the message box", seconds: 25 })
  dismissDialogs()
  // The wrong person would be worse than nobody
  await waitFor(() => isWith(username), { step: "their name above the conversation", seconds: 10 })
  return true
}

const CANNOT_WRITE = /you can'?t (message|send messages to) this account|not everyone can message this account|invite is accepted|accepts? your (invite|request)/i

const EMPTY_FOR_MS = 8000
const STEADY_FOR_MS = 2500
const SPINNER = '[role="progressbar"], svg[aria-label*="Loading" i]'

/**
 * Reads the open conversation. "Still loading" looks the same as "empty", so it is
 * only empty when their profile card is there and nothing else came for a while.
 * Null means we could not tell, and then nothing may be sent.
 */
const readConversation = async (username) => {
  let last = null
  let since = Date.now()
  return waitFor(() => {
    const area = findMessageArea()
    if (!area) return null
    const messages = messagesIn(area)
    const hasCard = hasName(area, username)
    const now = JSON.stringify([messages, hasCard])
    if (now !== last) [last, since] = [now, Date.now()]
    const wait = messages.length ? STEADY_FOR_MS : EMPTY_FOR_MS
    if (first(SPINNER, area) || Date.now() - since < wait || (!messages.length && !hasCard)) return null
    if (messages.some((m) => m.side === "unsure")) return null
    const theirs = messages.filter((m) => m.side === "theirs")
    return { count: messages.length, theirs: theirs.length ? theirs.at(-1).text || "Sent a picture or voice message" : null }
  }, { seconds: 25 }).catch(() => null)
}

/** Opens the conversation with one person and says what is in it. Writes nothing. */
const openChat = async ({ username }) => {
  if (document.hidden) chrome.runtime.sendMessage({ type: "ROBOT_SHOW" })
  try {
    if (!(await openConversation(username))) return { chat: "refused" }
  } catch (err) {
    if (CANNOT_WRITE.test(document.querySelector("main")?.innerText ?? "")) return { chat: "refused" }
    return { chat: "failed", detail: err.detail || err.reason || err.message }
  }
  const said = await readConversation(username)
  return said ? { chat: "read", url: location.href, ...said } : { chat: "failed", detail: "the messages" }
}

const sendMessage = async ({ username, text }) => {
  let hasPressed = false
  try {
    // Still the conversation that was just read, with nothing new in it
    if (!isWith(username)) return { result: "failed", detail: "their name above the conversation" }
    const before = theirsIn(findMessageArea()).length
    const PROBLEM = /not delivered|couldn'?t send|failed to send/gi
    const problems = () => findMessageArea().innerText.match(PROBLEM)?.length ?? 0
    const problemsBefore = problems() + (text.match(PROBLEM)?.length ?? 0)
    const findBox = () => first(COMPOSER)
    // Typed at once, this editor keeps only the last of several lines
    await writeText(findBox, text, ["paste", "type"])
    // People read their words once more
    await new Promise((resolve) => setTimeout(resolve, 1500 + Math.random() * 2500))
    if (findWarning()) return { result: "failed", detail: "a warning" }
    if (!isWith(username) || theirsIn(findMessageArea()).length !== before) return { result: "failed", detail: "the conversation changed" }

    const send = byLabel(/^send$/i, document.querySelector("main"))
    hasPressed = true
    if (send) send.click()
    else findBox().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }))
    // The box empties at once. Our words in the conversation are the better proof
    const isThere = () => messagesIn(findMessageArea()).some((m) => m.side !== "theirs" && wordsOf(m.text) && wordsOf(text).startsWith(wordsOf(m.text).slice(0, 40)))
    await waitFor(() => findBox() && !wordsOf(findBox().innerText) && isThere(), { seconds: 20 })
    const hasFailed = await waitFor(() => problems() > problemsBefore, { seconds: 3 }).catch(() => false)
    return hasFailed ? { result: "unclear" } : { result: "sent", url: location.href }
  } catch (err) {
    return hasPressed ? { result: "unclear" } : { result: "failed", detail: err.detail || err.reason || err.message }
  }
}

// ─── Whose account is this ────────────────────────────────────────────────────

const namesOf = (value) => (value ? Object.keys(value).slice(0, 12).join(" ") || "empty" : "nothing")

/**
 * Instagram does not tell every account in the same place, so there are three.
 * The answers also hold an email and a phone number. Only the name leaves this
 * page or, when there is none, what the fields are called.
 */
const findAccount = async () => {
  const viewer = viewerIn([...document.scripts].map((s) => s.textContent).join("\n"))
  if (viewer?.username) return { status: 200, note: "", username: viewer.username }

  const id = document.cookie.match(/(?:^|; )ds_user_id=(\d+)/)?.[1]
  const seen = [`page: ${viewer === null ? "nobody" : namesOf(viewer)}`, `id: ${id ? "yes" : "no"}`]
  const places = { form: "/api/v1/accounts/edit/web_form_data/", ...(id && { user: `/api/v1/users/${id}/info/` }) }
  let rest = {}
  for (const [place, path] of Object.entries(places)) {
    const { json, ...answer } = await readData(path)
    rest = answer
    const about = json?.form_data ?? json?.user
    if (about?.username) return { ...rest, username: about.username }
    seen.push(`${place}: ${rest.status} ${namesOf(about ?? json)}`)
    // A refusal is for the server to judge. Asking on would only make it worse
    if (!json && rest.note !== "no data") break
  }
  return { ...rest, username: null, seen: seen.join(", ") }
}

// ─── The steps ────────────────────────────────────────────────────────────────

const DO = {
  who: findAccount,

  get: ({ path }) => readPublic(path),

  chat: openChat,

  like: async () => {
    // The hearts beside comments are smaller. Those are not the post's own
    const big = (name) => [...document.querySelectorAll(`svg[aria-label="${name}"]`)].find((s) => Number(s.getAttribute("height")) >= 20)
    const heart = await waitFor(() => big("Unlike") || big("Like"), { seconds: 12 }).catch(() => null)
    if (heart?.getAttribute("aria-label") === "Like") buttonOf(heart)?.click()
    return {}
  },

  message: sendMessage,

  wait: ({ ms }) => new Promise((resolve) => setTimeout(resolve, ms, {})),
}

const runRobot = async () => {
  let answer = { isNewPage: true, ...(await describePage()) }
  for (;;) {
    const warning = findWarning()
    const task = await chrome.runtime.sendMessage({ type: "ROBOT_STEP", answer: { ...answer, warning } })
    if (task.do === "open") {
      if (!task.url.startsWith("https://www.instagram.com/")) return
      // The next page starts this script again and reports what it sees
      location.assign(task.url)
      return
    }
    if (!DO[task.do]) return
    answer = await DO[task.do](task)
  }
}

runRobot()
