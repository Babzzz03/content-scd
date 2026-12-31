// The hands of the lead robot, inside instagram.com. Does the one step it is
// given and reports back, until it hears "done". Loaded after schedulers/page.js.
//
// It can only read the few addresses below and never sends anything about people
// PostFlow did not ask for. Private messages of others stay on this computer.

const READABLE = [
  "/api/v1/users/web_profile_info/?",
  "/api/v1/tags/web_info/?",
  "/api/v1/web/search/topsearch/?",
  "/api/v1/locations/web_info/?",
]

const readData = async (path) => {
  try {
    const res = await fetch(`https://www.instagram.com${path}`, {
      headers: { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest", Accept: "application/json" },
      credentials: "include",
      signal: AbortSignal.timeout(30_000),
    })
    // A refusal is often a web page instead of data
    const json = await res.json().catch(() => null)
    return { status: res.status, json: res.ok ? json : null, note: res.ok ? "" : String(json?.message ?? "") }
  } catch (err) {
    return { status: 0, json: null, note: err.message }
  }
}

// ─── What Instagram is telling us ─────────────────────────────────────────────

const findWarning = () => {
  const dialogs = all('[role="dialog"]').map((d) => d.innerText).join(" ")
  if (/^\/(challenge|accounts\/suspended)/.test(location.pathname) || /confirm that it'?s you|we need to confirm|help us confirm/i.test(`${document.title} ${dialogs}`)) return "checkpoint"
  if (/try again later|we (restrict|limit) (certain|how often)|action (was )?blocked|temporarily blocked/i.test(dialogs)) return "blocked"
  if (/^\/accounts\/login/.test(location.pathname) || first('input[name="password"]')) return "signed_out"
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
  if (!row) return false
  row.click()
  const chat = await waitFor(() => byLabel(/^(chat|next)$/i, dialog()), { seconds: 10 }).catch(() => null)
  if (!chat) return false
  chat.click()

  await waitFor(() => /^\/direct\/t\//.test(location.pathname) && first(COMPOSER), { step: "the message box", seconds: 25 })
  dismissDialogs()
  // The wrong person would be worse than nobody
  await waitFor(() => [...document.querySelectorAll("main a[href]")].some((a) => a.getAttribute("href").toLowerCase() === `/${username.toLowerCase()}/`) || document.querySelector("main").innerText.toLowerCase().includes(username.toLowerCase()), { step: "their name above the conversation", seconds: 10 })
  return true
}

const sendMessage = async ({ username, text }) => {
  if (document.hidden) chrome.runtime.sendMessage({ type: "ROBOT_SHOW" })
  let hasPressed = false
  try {
    if (!(await openConversation(username))) return { result: "refused" }
    const findBox = () => first(COMPOSER)
    // Typed at once, this editor keeps only the last of several lines
    await writeText(findBox, text, ["paste", "type"])
    // People read their words once more
    await new Promise((resolve) => setTimeout(resolve, 1500 + Math.random() * 2500))
    if (findWarning()) return { result: "failed", detail: "a warning" }

    const send = byLabel(/^send$/i, document.querySelector("main"))
    hasPressed = true
    if (send) send.click()
    else findBox().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }))
    // The box empties once Instagram has taken it
    await waitFor(() => findBox() && !wordsOf(findBox().innerText), { seconds: 20 })
    return { result: "sent", url: location.href }
  } catch (err) {
    return hasPressed ? { result: "unclear" } : { result: "failed", detail: err.detail || err.reason || err.message }
  }
}

// ─── The steps ────────────────────────────────────────────────────────────────

const DO = {
  who: async () => {
    const { json, ...rest } = await readData("/api/v1/accounts/edit/web_form_data/")
    // That answer also holds their email and phone number. Only the name leaves this page
    return { ...rest, username: json?.form_data?.username ?? null }
  },

  get: async ({ path }) => (READABLE.some((start) => path.startsWith(start)) ? readData(path) : { status: 0, json: null, note: "not allowed" }),

  inbox: async ({ watch }) => {
    const { json, ...rest } = await readData("/api/v1/direct_v2/inbox/?visual_message_return_type=unseen&thread_message_limit=5&persistentBadging=true&limit=50")
    const list = json?.inbox?.threads
    if (!Array.isArray(list)) return { ...rest, threads: null }
    const wanted = new Set(watch.map((name) => name.toLowerCase()))
    const threads = list
      .filter((t) => t.users?.length === 1 && wanted.has(String(t.users[0].username).toLowerCase()))
      .map((t) => {
        const [them] = t.users
        const theirId = String(them.pk ?? them.pk_id ?? them.id)
        const said = (t.items ?? []).find((i) => String(i.user_id) === theirId && i.item_type !== "action_log")
        return {
          username: them.username, threadId: t.thread_id,
          text: said ? said.text || "Sent a picture or voice message" : "",
          at: said?.timestamp ? Number(said.timestamp) / 1000 : null,
        }
      })
    return { ...rest, threads }
  },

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
