// Reads a page the customer asked about: the posts of a search, or one post to
// reuse. One page, no clicks, no typing. The tab closes again by itself.

const READERS = {
  x: { files: ["readers/x.js"], url: ([search]) => `https://x.com/search?q=${encodeURIComponent(search)}&f=live` },
  instagram: { files: ["readers/instagram-public.js", "readers/instagram.js"], url: () => "https://www.instagram.com/" },
}

let isReading = false

/** Opens one page, lets `files` read it, and closes it again. */
const readPage = async ({ url, files, input }, postflowTab) => {
  if (isReading) return { ok: false, reason: "busy" }
  isReading = true
  let tab
  let result
  try {
    tab = await chrome.tabs.create({ url, active: true, openerTabId: postflowTab.id })
    if (!(await isLoaded(tab.id, url))) result = { ok: false, reason: "not_loaded" }
    else {
      const target = { tabId: tab.id }
      await chrome.scripting.executeScript({ target, files: ["schedulers/page.js", ...files] })
      const [answer] = await chrome.scripting.executeScript({ target, func: (value) => globalThis.postflowRead(value), args: [input] })
      result = answer.result
    }
  } catch (err) {
    result = { ok: false, reason: "page_left", detail: err.message }
  } finally {
    isReading = false
    // Left open when the customer has to sign in or answer a question there
    if (tab && !["signed_out", "check_needed"].includes(result?.reason)) {
      await chrome.tabs.remove(tab.id).catch(() => { /* already closed */ })
      await chrome.tabs.update(postflowTab.id, { active: true }).catch(() => { /* PostFlow was closed */ })
    }
  }
  return result ?? { ok: false, reason: "page_left" }
}

/** What a search shows, to comment on by hand. */
const readPosts = async ({ platform, searches }, postflowTab) => {
  const isValid = Object.hasOwn(READERS, platform) && Array.isArray(searches) && searches.length > 0 &&
    searches.length <= 3 && searches.every((s) => typeof s === "string" && s.length > 0 && s.length <= 100)
  if (!isValid) return { ok: false, reason: "bad_request" }
  const { files, url } = READERS[platform]
  return readPage({ url: url(searches), files, input: searches }, postflowTab)
}

/** One post on X with its pictures, which X shows only to people who are signed in. */
const readPost = async ({ postId }, postflowTab) => {
  if (!/^\d{1,20}$/.test(postId)) return { ok: false, reason: "bad_request" }
  return readPage({ url: `https://x.com/i/status/${postId}`, files: ["readers/x-post.js"], input: postId }, postflowTab)
}
