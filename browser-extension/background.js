// Four jobs, all only when PostFlow's own page asks:
//   CONNECT   reads one session cookie and sends it straight to PostFlow's
//             server. The page only hears how it went
//   READ_POSTS and READ_POST  the posts of one search, or one post, see reading.js
//   LEADS_START and LEADS_STOP  the lead robot on Instagram, see leads.js
//   SCHEDULE  fills in the platform's own scheduler, see scheduling.js
importScripts("config.js", "platforms.js", "scheduling.js", "leads.js", "reading.js", "readers/instagram-name.js")

const isPostFlow = (sender) => {
  try {
    return sender.id === chrome.runtime.id && sender.frameId === 0 && new URL(sender.url).origin === POSTFLOW.site
  } catch {
    return false
  }
}

// ─── Whose account is it ───────────────────────────────────────────────────────

const ask = (url, headers = {}) => fetch(url, { headers, credentials: "include", signal: AbortSignal.timeout(8000) })

const NAME_FINDERS = {
  instagram: async () => {
    const res = await ask("https://www.instagram.com/api/v1/accounts/edit/web_form_data/", {
      "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest",
    })
    const name = (await res.json().catch(() => null))?.form_data?.username
    // Some accounts get that answer without a name in it
    return name || viewerIn(await (await ask("https://www.instagram.com/")).text())?.username
  },
  // X writes the signed in user into its own start page
  x: async () => {
    const page = await (await ask("https://x.com/home")).text()
    // More than one name means we cannot tell which is theirs
    const names = new Set([...page.matchAll(/"screen_name":"(\w{1,15})"/g)].map((m) => m[1]))
    return names.size === 1 ? [...names][0] : null
  },
  linkedin: async () => {
    // LinkedIn wants this cookie repeated as a header. It is not the session itself
    const token = (await chrome.cookies.get({ url: PLATFORMS.linkedin.url, name: "JSESSIONID" }))?.value.replace(/"/g, "")
    const res = await ask("https://www.linkedin.com/voyager/api/me", { "csrf-token": token })
    return JSON.stringify(await res.json()).match(/"publicIdentifier":"([^"]+)"/)?.[1]
  },
}

/**
 * The name of the signed in account, so the cookie is saved under the right one.
 * Null when the platform does not say: the user's own typing is used then.
 */
const findUsername = async (platform) => {
  try {
    return (await NAME_FINDERS[platform]()) || null
  } catch (err) {
    console.warn(`Could not look up the ${platform} name:`, err.message)
    return null
  }
}

const connect = async ({ platform, code, username }) => {
  if (!PLATFORMS[platform] || !code) return { ok: false, reason: "bad_request" }
  const cookie = await readCookie(platform)
  if (!cookie) return { ok: false, reason: "signed_out" }

  const name = (await findUsername(platform)) || String(username || "").trim().replace(/^@/, "")
  if (!name) return { ok: false, reason: "needs_username" }

  try {
    const res = await fetch(`${POSTFLOW.api}/platforms/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, cookie, username: name }),
      signal: AbortSignal.timeout(20000),
    })
    const body = await res.json()
    return res.ok ? { ok: true, username: name } : { ok: false, reason: "refused", message: body.error }
  } catch {
    return { ok: false, reason: "unreachable" }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // From our own script in the composer
  if (message?.type === "PRESSING" && sender.id === chrome.runtime.id) return sendResponse(allowPress(sender))
  if (message?.type === "ROBOT_STEP" && sender.id === chrome.runtime.id) {
    nextStep(message.answer, sender).then(sendResponse)
    return true
  }
  if (message?.type === "ROBOT_SHOW" && sender.id === chrome.runtime.id) return void chrome.windows.update(sender.tab.windowId, { focused: true })
  if (!isPostFlow(sender)) return
  if (message?.type === "CONNECT") connect(message).then(sendResponse)
  else if (message?.type === "SCHEDULE") schedule(message, sender.tab).then(sendResponse)
  else if (message?.type === "READ_POSTS") readPosts(message, sender.tab).then(sendResponse)
  else if (message?.type === "READ_POST") readPost(message, sender.tab).then(sendResponse)
  else if (message?.type === "LEADS_START") startRobot(message).then(sendResponse)
  else if (message?.type === "LEADS_STOP") closeRobot().then(() => sendResponse({ ok: true }))
  else return
  return true // the answer comes later
})
