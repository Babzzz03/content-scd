// Runs only on PostFlow's own pages, and carries messages between the page and
// the extension. Cookies never pass through here, so nothing on the page can
// read one.

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return
  const { from, id, type, ...request } = event.data || {}
  if (from !== "postflow-page" || !id) return

  const answer = (result) =>
    window.postMessage({ from: "postflow-extension", id, ...result }, location.origin)

  // Says what this version can do, so an older one is not asked for more
  if (type === "PING") return answer({ ok: true, can: ["CONNECT", "SCHEDULE", "PUBLISH", "LEADS", "LEADS_CHAT", "READ_POSTS", "READ_POST", "READ_VIDEO"] })
  if (!["CONNECT", "SCHEDULE", "LEADS_START", "LEADS_STOP", "READ_POSTS", "READ_POST"].includes(type)) return

  try {
    chrome.runtime.sendMessage({ ...request, type }, (result) => {
      answer(chrome.runtime.lastError || !result ? { ok: false, reason: "extension_error" } : result)
    })
  } catch {
    // The extension was updated while this page was open
    answer({ ok: false, reason: "extension_reloaded" })
  }
})
