// Runs inside the platform's own page. Helpers for filling in its composer.
// Loaded together with one of x.js or linkedin.js, which describe the steps.

/** Stops the run. The reason decides what the customer is told */
const stop = (reason, detail = "") => {
  throw Object.assign(new Error(detail || reason), { reason, detail })
}

const isVisible = (el) => el.getClientRects().length > 0
const all = (selector, root = document) => [...root.querySelectorAll(selector)].filter(isVisible)
const first = (selector, root) => all(selector, root)[0]
const isOff = (button) => button.disabled || button.getAttribute("aria-disabled") === "true"
const labelOf = (button) => button.innerText.trim() || button.getAttribute("aria-label") || ""

/**
 * These pages build themselves in stages, so a fixed wait is always wrong on
 * somebody's connection. Ask until it is there.
 */
const waitFor = async (find, { step, seconds = 20 }) => {
  const end = Date.now() + seconds * 1000
  for (;;) {
    const found = find()
    if (found) return found
    if (Date.now() > end) stop("not_found", step)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
}

// ─── Text ─────────────────────────────────────────────────────────────────────

/** Editors split lines and draw emoji as pictures, so only the words are compared */
const wordsOf = (text) => text.normalize("NFC").replace(/[\s\u200b-\u200d\ufe0f\ufeff]|\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}/gu, "")

/** Some platforms use a rich editor, others an ordinary text field */
const textIn = (editor) => editor?.value ?? editor?.innerText ?? ""

const WRITERS = {
  paste: (editor, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData("text/plain", text)
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
  },
  type: (_editor, text) => document.execCommand("insertText", false, text),
}

/** The editor is asked for again each time, because these pages replace it while loading */
const writeText = async (findEditor, text, writers) => {
  const isDone = () => wordsOf(textIn(findEditor())) === wordsOf(text)
  for (const writer of writers) {
    const editor = await waitFor(findEditor, { step: "the text box" })
    editor.focus()
    if (wordsOf(textIn(editor))) {
      document.execCommand("selectAll")
      // Some editors only hear about a selection a moment later, and would
      // delete nothing. Then the next try is added to the wrong text
      await new Promise((resolve) => setTimeout(resolve, 200))
      document.execCommand("delete")
      await waitFor(() => findEditor() && !wordsOf(textIn(findEditor())), { seconds: 3 }).catch(() => stop("text_changed"))
    }
    WRITERS[writer](editor, text)
    const isRight = await waitFor(isDone, { seconds: 4 }).catch(() => false)
    if (isRight) return
  }
  stop("text_changed")
}

// ─── Pictures and videos ──────────────────────────────────────────────────────

const HAND_OVERS = 4

/**
 * `isTaken` says whether the page shows the files. X, in Chrome itself, ignores the
 * first files it is given and takes the same ones the second time. Without
 * `isTaken` they are given once, because giving them twice could add them twice.
 */
const attach = async (findInput, urls, isTaken) => {
  const files = await Promise.all(urls.map(async (url, i) => {
    const res = await fetch(url).catch(() => null)
    if (!res?.ok) stop("media")
    const blob = await res.blob()
    // Cloudinary tells Chrome "video/mp4;codecs=avc1", and X ignores a file with
    // anything but the plain type, without a word
    const type = blob.type.split(";")[0].trim()
    return new File([blob], `postflow-${i + 1}.${type.split("/")[1] || "jpg"}`, { type })
  }))
  const input = await waitFor(findInput, { step: "the picture button" })
  if (files.length > 1 && !input.multiple) stop("media")
  const handOver = (field) => {
    const transfer = new DataTransfer()
    for (const file of files) transfer.items.add(file)
    field.files = transfer.files
    field.dispatchEvent(new Event("change", { bubbles: true }))
  }
  handOver(input)
  if (!isTaken) return
  for (let given = 1; !(await waitFor(isTaken, { seconds: 8 }).catch(() => false)); given++) {
    if (given === HAND_OVERS) stop("media")
    // Asked for again, because the page may have replaced it
    handOver(await waitFor(findInput, { step: "the picture button" }))
  }
}

const STALLED_SECONDS = 120

/**
 * A video on slow internet takes minutes, and that is fine as long as it moves.
 * `progress` describes how far it is, and the clock starts again when that changes.
 */
const waitForUpload = async (isDone, progress) => {
  let last = null
  let movedAt = Date.now()
  await waitFor(() => {
    if (isDone()) return true
    const now = progress()
    if (now !== last) [last, movedAt] = [now, Date.now()]
    if (Date.now() - movedAt > STALLED_SECONDS * 1000) stop("upload_stalled", last)
    return false
  }, { step: "the uploaded picture or video", seconds: 3600 })
}

// ─── Fields ───────────────────────────────────────────────────────────────────

const setValue = (field, value) => {
  field.focus()
  // Past anything the page has put in front of it to keep track of its own value
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, value)
  field.dispatchEvent(new Event("input", { bubbles: true }))
  field.dispatchEvent(new Event("change", { bubbles: true }))
  field.blur()
}

const pad = (n) => String(n).padStart(2, "0")

/** For the browser's own date and time boxes, which always use this form */
const isoDate = (at) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
const isoTime = (at) => `${pad(at.getHours())}:${pad(at.getMinutes())}`

// ─── The last press ───────────────────────────────────────────────────────────

/**
 * Presses the final button, but only when its label is no longer the one it had
 * before a time was chosen. The same button posts at once when no time is set,
 * and that is the one mistake that cannot be undone. Posting at once is the other
 * way round: then the label must not have changed.
 */
const pressFinal = async (findButton, labelBefore, isDone, { isNow = false } = {}) => {
  const button = await waitFor(() => {
    const found = findButton()
    return found && !isOff(found) && (labelOf(found) === labelBefore) === isNow && found
  }, { step: isNow ? "the Post button" : "the Schedule button" })

  // From here on a closed tab may mean the post was taken, so the extension
  // hears it first. It also says no when it has already given up on this run
  const { go } = await chrome.runtime.sendMessage({ type: "PRESSING" })
  if (!go) stop("gave_up")
  button.click()
  const isClosed = await waitFor(isDone, { seconds: 40 }).catch(() => false)
  return { state: !isClosed ? "unclear" : isNow ? "posted" : "held" }
}

/** Called by the extension. Never throws, so a reason always comes back */
const runSchedule = async (steps, post) => {
  try {
    return await steps({ ...post, at: post.at && new Date(post.at) })
  } catch (err) {
    return { state: "failed", reason: err.reason ?? "page_error", detail: err.detail ?? err.message }
  }
}
