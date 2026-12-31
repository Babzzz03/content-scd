// Runs only on PostFlow's own pages, and carries messages between the page and
// the extension. Cookies never pass through here, so nothing on the page can
// read one.

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return
  const { from, id, type, platform, code, username } = event.data || {}
  if (from !== "postflow-page" || !id) return

  const answer = (result) =>
    window.postMessage({ from: "postflow-extension", id, ...result }, location.origin)

  if (type === "PING") return answer({ ok: true })
  if (type !== "CONNECT") return

  try {
    chrome.runtime.sendMessage({ type, platform, code, username }, (result) => {
      answer(chrome.runtime.lastError || !result ? { ok: false, reason: "extension_error" } : result)
    })
  } catch {
    // The extension was updated while this page was open
    answer({ ok: false, reason: "extension_reloaded" })
  }
})
