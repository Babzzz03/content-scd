// LinkedIn's own scheduler, behind the clock in the "Start a post" box.
//
// LinkedIn is moving members to a new composer, so both are handled: the old one
// (share-box, "Next") and the new one (data-testid date-picker-input, "Confirm").

const liDialog = () => all('[role="dialog"], .share-box').at(-1)
const inBox = (selector) => liDialog() && first(selector, liDialog())
const EDITOR = '[role="textbox"][contenteditable="true"], .ql-editor[contenteditable="true"], [contenteditable="true"]'
const DATE_BOX = '[data-testid="date-picker-input"], #share-post__scheduled-date, input[id*="scheduled-date"]'
const TIME_BOX = '[data-testid="time-picker-input"], #share-post__scheduled-time, input[id*="scheduled-time"]'
const PREVIEW = 'img[src^="blob:"], img[src^="data:"], img[src*="dms/image"], .share-creation-state__preview-container img, .update-components-image img'

const byText = (...labels) => all("button", liDialog()).find((b) => labels.includes(b.innerText.trim()))
const liButton = () => inBox(".share-actions__primary-action") ?? byText("Post", "Schedule")
const nextButton = () => inBox(".share-box-footer__primary-btn") ?? byText("Next", "Confirm", "Done")

const liProblem = () => {
  if (/^\/checkpoint\//.test(location.pathname)) stop("check_needed")
  if (/^\/(login|uas|authwall|signup)/.test(location.pathname) || first("#session_password, #password")) stop("signed_out")
}

// ─── Date and time ────────────────────────────────────────────────────────────

const dayMonth = (at) => `${at.getDate()}/${at.getMonth() + 1}/${at.getFullYear()}`
const monthDay = (at) => `${at.getMonth() + 1}/${at.getDate()}/${at.getFullYear()}`
const numbersIn = (text) => text.split(/\D+/).filter(Boolean).map(Number).join("/")

/**
 * 2/1 is a different day in Lagos than in New York, and the box does not say
 * which it means. The day it already shows is today or close to it, so that
 * tells us, except when day and month are the same number.
 */
const findDateStyle = (box) => {
  const hint = box.placeholder.toLowerCase()
  if (/^m/.test(hint)) return monthDay
  if (/^d/.test(hint)) return dayMonth
  const near = [0, 1, 2].map((n) => new Date(Date.now() + n * 86_400_000))
  const fits = [monthDay, dayMonth].filter((style) => near.some((day) => style(day) === numbersIn(box.value)))
  return fits.length === 1 ? fits[0] : null
}

const monthNames = (at) => ["short", "long"].flatMap((month) =>
  [document.documentElement.lang || "en", "en"].map((lang) => new Intl.DateTimeFormat(lang, { month }).format(at).toLowerCase()))

/**
 * The dialog repeats the chosen moment in words, such as "Sat, Jan 2, 9:00 AM".
 * Month and day must stand together, or the 9 of "9:00" would pass for a day.
 */
const isShownInWords = (at) => {
  const words = liDialog()?.innerText.toLowerCase() ?? ""
  const day = at.getDate()
  return monthNames(at).some((name) =>
    new RegExp(`${name}\\.?\\s+${day}(?!\\d)|(?<!\\d)${day}\\.?\\s+(de\\s+)?${name}`).test(words))
}

const chooseTime = async (at) => {
  const dateBox = await waitFor(() => inBox(DATE_BOX), { step: "the date box" })
  const timeBox = await waitFor(() => inBox(TIME_BOX), { step: "the time box" })

  const usesHalves = /[ap]\.?m/i.test(timeBox.value + timeBox.placeholder)
  const timeText = usesHalves ? `${at.getHours() % 12 || 12}:${pad(at.getMinutes())} ${at.getHours() < 12 ? "AM" : "PM"}` : isoTime(at)
  // Zeros are kept only where LinkedIn itself writes them
  const usesZeros = /(^|\D)0\d/.test(dateBox.value) || /mm|dd/i.test(dateBox.placeholder)
  const write = (style) => style(at).split("/").map((n) => (usesZeros ? n.padStart(2, "0") : n)).join("/")

  const fill = async (dateText) => {
    setValue(inBox(DATE_BOX), dateText)
    setValue(inBox(TIME_BOX), timeText)
    const isSet = () =>
      numbersIn(inBox(DATE_BOX)?.value ?? "") === numbersIn(dateText) &&
      inBox(TIME_BOX)?.value.replace(/\s/g, " ").toUpperCase() === timeText
    await waitFor(isSet, { seconds: 5 }).catch(() => stop("date_refused"))
  }

  if (dateBox.type === "date") return fill(isoDate(at))
  const style = findDateStyle(dateBox)
  if (style || at.getDate() === at.getMonth() + 1) return fill(write(style ?? monthDay))
  // On a day like 1/1 the box gives nothing away. Try both, and only go on with
  // the one LinkedIn repeats back in words
  for (const guess of [monthDay, dayMonth]) {
    await fill(write(guess))
    if (await waitFor(() => isShownInWords(at), { seconds: 3 }).catch(() => false)) return
  }
  stop("date_unsure")
}

// ─── Steps ────────────────────────────────────────────────────────────────────

const openBox = async () => {
  const find = () => { liProblem(); return inBox(EDITOR) }
  // ?shareActive=true opens it by itself. If not, the box on the feed does
  const opened = await waitFor(find, { seconds: 12 }).catch((err) => { if (err.reason !== "not_found") throw err })
  if (opened) return
  const start = await waitFor(() => first('[aria-label*="Start a post"]') ?? all('button, [role="button"]').find((b) => b.innerText.trim() === "Start a post"), { step: "Start a post" })
  start.click()
  await waitFor(find, { step: "the post box" })
}

const addPictures = async (mediaUrls) => {
  const findInput = () => liDialog()?.querySelector('input[type="file"]')
  if (!findInput()) {
    const button = await waitFor(() => inBox('button[aria-label*="Add media" i], button[aria-label*="photo" i]'), { step: "the picture button" })
    button.click()
  }
  await attach(findInput, mediaUrls)
  // The picture gets a screen of its own first, with Next at the bottom
  const progress = () => [...liDialog()?.querySelectorAll('progress, [role="progressbar"]') ?? []].map((p) => p.getAttribute("aria-valuenow") ?? p.getAttribute("value")).join()
  await waitForUpload(() => {
    if (inBox(EDITOR) && inBox(PREVIEW)) return true
    const next = nextButton()
    if (next && !isOff(next) && !inBox(EDITOR)) next.click()
    return false
  }, progress)
}

const scheduleOnLinkedIn = async ({ parts: [{ text, mediaUrls }], at }) => {
  await openBox()
  const account = first('[role="dialog"] .share-unified-settings-entry-button, [role="dialog"] .artdeco-entity-lockup__title')?.innerText.trim().split("\n")[0] ?? null
  if (mediaUrls.length) await addPictures(mediaUrls)
  const findEditor = () => inBox(EDITOR)
  await writeText(findEditor, text, ["type", "paste"])

  await waitFor(() => liButton() && !isOff(liButton()), { seconds: 15 }).catch(() => stop("text_refused"))
  const labelBefore = labelOf(liButton())

  const findClock = () => inBox(".share-actions__scheduled-post-btn") ??
    all("button, a", liDialog()).find((b) => b !== liButton() && (b.querySelector("svg#clock-medium") || /schedule/i.test(b.getAttribute("aria-label") ?? "")))
  ;(await waitFor(findClock, { step: "the clock button" })).click()
  await chooseTime(at)
  const next = await waitFor(() => nextButton() && !isOff(nextButton()) && nextButton(), { seconds: 5 }).catch(() => stop("date_refused"))
  next.click()

  await waitFor(() => wordsOf(findEditor()?.innerText ?? "") === wordsOf(text), { seconds: 10 }).catch(() => stop("text_changed"))
  const result = await pressFinal(liButton, labelBefore, () => !inBox(EDITOR))
  return { ...result, account }
}

globalThis.postflowSchedule = (post) => runSchedule(scheduleOnLinkedIn, post)
