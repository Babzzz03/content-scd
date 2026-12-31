// Reads one session cookie, when the user presses Connect in PostFlow, and sends
// it straight to PostFlow's server. The page that asked only hears how it went.
importScripts("config.js", "platforms.js")

const isPostFlow = (sender) => {
  try {
    return sender.id === chrome.runtime.id && sender.frameId === 0 && new URL(sender.url).origin === POSTFLOW.site
  } catch {
    return false
  }
}

/**
 * The name of the signed in Instagram account, so the cookie is saved under the
 * right one. Null when Instagram does not say: the user's own typing is used then.
 */
const findUsername = async (platform) => {
  if (platform !== "instagram") return null
  try {
    const res = await fetch("https://www.instagram.com/api/v1/accounts/edit/web_form_data/", {
      headers: { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest" },
      credentials: "include",
      signal: AbortSignal.timeout(8000),
    })
    return (await res.json())?.form_data?.username || null
  } catch {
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
  if (message?.type !== "CONNECT" || !isPostFlow(sender)) return
  connect(message).then(sendResponse)
  return true // the answer comes later
})
