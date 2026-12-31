// X's own scheduler, at https://x.com/compose/post
//
// X rebuilt this window at the end of 2026. NEW is what it looks like now, seen
// on the real site on 31 December 2026. OLD is kept for whoever still has it.
//
// The page behind the window has a second text box of its own, so everything is
// looked up inside the window.

const composer = () => first('[role="dialog"][data-composer]')
const oldDialog = () => all('[role="dialog"]').at(-1)
const within = (root, selector) => root && first(selector, root)

const xProblem = () => {
  const isLogin = /^\/(i\/(flow|jf)\/.*)?(login|signup|onboarding)/.test(location.pathname) || first('[role="dialog"][aria-label="Log in to X"], [data-testid="loginButton"], input[autocomplete="username"]')
  if (isLogin) stop("signed_out")
  if (/^\/account\/access/.test(location.pathname) || first('iframe[src*="funcaptcha"], iframe[title*="captcha" i]')) stop("check_needed")
}

const nameFrom = (text) => text?.match(/@(\w{1,15})/)?.[1]

// ─── The window as it is now ──────────────────────────────────────────────────

/** Opens over the window and belongs to nobody, so it is known by its clock */
const calendar = () => all('[role="dialog"]:not([data-composer])').find((d) => d.querySelector('input[type="time"]'))
const buttonNamed = (root, pattern) => all("button", root).find((b) => pattern.test(b.getAttribute("aria-label") ?? "") || pattern.test(b.innerText.trim()))

const NEW = {
  isHere: () => Boolean(composer()),
  /** A thread has one box for every part */
  findEditor: (part = 0) => composer() && all("textarea", composer())[part],
  addPart: async (part) => {
    // Comes after the box that was used last, which is the one just filled
    ;(await waitFor(() => { const b = buttonNamed(composer(), /^add another post$/i); return b && !isOff(b) && b }, { step: "the button for the next part" })).click()
    await waitFor(() => NEW.findEditor(part), { step: `the box for part ${part + 1}` })
  },
  // Its picture carries the name of whoever is about to post
  signedInAs: () => nameFrom(within(composer(), 'img[alt^="@"]')?.alt),
  findFiles: () => composer()?.querySelector('input[type="file"]'),
  /** Shown at once, long before they are uploaded */
  tilesOf: (part) => (NEW.findEditor(part).closest("[data-media-upload-dropzone]") ?? composer()).querySelectorAll("[data-media-tile]"),
  hasUploaded: (count, part) => {
    const tiles = NEW.tilesOf(part)
    // More than we gave: they came in twice, and must not go out like that
    if (tiles.length > count) stop("media")
    if (all('button[aria-label^="Retry"]', composer()).some((b) => !b.closest("[inert]"))) stop("media")
    return tiles.length === count && !composer().querySelector("progress")
  },
  // "clip.mp4: Uploading 34"
  progress: () => [...composer().querySelectorAll("progress")].map((p) => `${p.getAttribute("aria-label")} ${p.getAttribute("value")}`).join(),
  // The last button of the window. Its label is Post, and Schedule once a time is set
  findSubmit: () => all('[data-slot="xds-modal-footer"] button', composer()).filter((b) => b.innerText.trim()).at(-1),

  chooseTime: async (at) => {
    ;(await waitFor(() => buttonNamed(composer(), /^schedule post$/i), { step: "the calendar button" })).click()
    // The days come a moment after the calendar itself
    const nextMonth = () => calendar() && buttonNamed(calendar(), /^next month$/i)
    await waitFor(nextMonth, { step: "the calendar" })

    const names = [document.documentElement.lang || "en-US", "en-US"].map((lang) =>
      new Intl.DateTimeFormat(lang, { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(at).toLowerCase())
    const findDay = () => all('[role="gridcell"] button', calendar()).find((b) => names.includes((b.getAttribute("aria-label") ?? "").toLowerCase()) && !b.disabled)
    const shownMonth = () => within(calendar(), '[data-slot="xds-menu-trigger"]')?.innerText
    for (let months = 0; !findDay(); months++) {
      const before = shownMonth()
      if (months > 20 || isOff(nextMonth())) stop("date_refused")
      nextMonth().click()
      await waitFor(() => shownMonth() !== before, { seconds: 5 }).catch(() => stop("date_refused"))
    }
    findDay().click()

    // While the months slide past each other, two days are marked. A time typed
    // before that has settled is lost
    const isDaySet = () => {
      const days = all('[role="gridcell"][aria-selected="true"] button', calendar())
      return days.length === 1 && names.includes((days[0].getAttribute("aria-label") ?? "").toLowerCase())
    }
    await waitFor(isDaySet, { seconds: 8 }).catch(() => stop("date_refused"))
    const clock = () => calendar().querySelector('input[type="time"]')
    setValue(clock(), isoTime(at))
    // X marks the same time in its list once it has understood
    const half = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(at).replace(/\s/g, " ")
    const isTimeSet = () => clock().value === isoTime(at) &&
      all('[role="option"][aria-selected="true"]', calendar()).some((o) => [half, isoTime(at)].includes(o.innerText.trim().replace(/\s/g, " ")))
    await waitFor(() => isDaySet() && isTimeSet(), { seconds: 6 }).catch(() => stop("date_refused"))
    // This only sets the time. The post itself goes with the button of the window
    all("button", calendar()).filter((b) => b.innerText.trim() && b.getAttribute("role") !== "option").at(-1).click()
    await waitFor(() => !calendar(), { seconds: 5 }).catch(() => stop("date_refused"))

    // X repeats it in words: "Will send on Tue, Jan 5, 2027 at 5:37 PM"
    const said = await waitFor(() => composer().innerText.match(/Will send on .*/)?.[0], { seconds: 5 }).catch(() => null)
    const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(at)
    const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(at)
    const plain = (text) => text.replace(/\s/g, " ")
    if (said && !(plain(said).includes(plain(day)) && plain(said).includes(plain(time)))) stop("date_refused")
  },
}

// ─── The window as it was ─────────────────────────────────────────────────────

/**
 * A row of lists whose order depends on the language. What each one is can be
 * told from what it offers, which works in every language.
 */
const LISTS = {
  year: (o) => o.every((x) => /^\d{4}$/.test(x.value)),
  minute: (o) => o.length === 60,
  // The values are numbers, the texts are names
  month: (o) => o.length <= 12 && o.every((x) => /^\d+$/.test(x.value) && !/^\d+$/.test(x.text.trim())),
  day: (o) => o.length >= 28 && o.length <= 31,
  hour: (o) => [12, 24].includes(o.length) && o.every((x) => /^\d+$/.test(x.text.trim())),
  half: (o) => o.length === 2 && o.every((x) => !/^\d+$/.test(x.value)),
}

const optionsOf = (list) => [...list.options].filter((o) => o.value !== "" && !o.disabled)
const findList = (kind) => all("select", oldDialog()).find((list) => optionsOf(list).length && LISTS[kind](optionsOf(list)))

const chooseFromList = async (kind, wanted) => {
  const list = await waitFor(() => findList(kind), { step: `the ${kind} list` })
  const options = optionsOf(list)
  const option = (kind === "half" ? options[wanted] : options.find((o) => Number(o.value) === wanted)) ?? stop("date_refused")
  if (list.value !== option.value) setValue(list, option.value)
}

const fillOldCalendar = async (at) => {
  const day = first('input[type="date"]', oldDialog())
  const time = first('input[type="time"]', oldDialog())
  if (day && time) {
    setValue(day, isoDate(at))
    setValue(time, isoTime(at))
    return () => first('input[type="date"]', oldDialog())?.value === isoDate(at) && first('input[type="time"]', oldDialog())?.value.slice(0, 5) === isoTime(at)
  }

  const hasHalves = Boolean(findList("half"))
  const hour = hasHalves ? at.getHours() % 12 || 12 : at.getHours()
  // Year and month first, because the days on offer depend on them
  const wanted = { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate(), hour, minute: at.getMinutes() }
  const half = at.getHours() < 12 ? 0 : 1
  for (const [kind, value] of Object.entries(wanted)) await chooseFromList(kind, value)
  if (hasHalves) await chooseFromList("half", half)

  return () => Object.entries(wanted).every(([kind, value]) => Number(findList(kind)?.value) === value) &&
    (!hasHalves || findList("half")?.value === optionsOf(findList("half"))[half].value)
}

const OLD = {
  isHere: () => Boolean(within(oldDialog(), '[data-testid="tweetTextarea_0"]')),
  findEditor: (part = 0) => within(oldDialog(), `[data-testid="tweetTextarea_${part}"]`),
  addPart: async () => stop("not_found", "threads in the older post window"),
  signedInAs: () => nameFrom(first('[data-testid="SideNav_AccountSwitcher_Button"]')?.innerText),
  findFiles: () => oldDialog()?.querySelector('input[data-testid="fileInput"]'),
  hasUploaded: () => within(oldDialog(), '[data-testid="attachments"]') && !within(oldDialog(), '[role="progressbar"][aria-valuenow]:not([aria-valuenow="100"])'),
  progress: () => within(oldDialog(), '[role="progressbar"]')?.getAttribute("aria-valuenow") ?? "",
  findSubmit: () => within(oldDialog(), '[data-testid="tweetButton"]'),

  chooseTime: async (at) => {
    ;(await waitFor(() => within(oldDialog(), '[data-testid="scheduleOption"]'), { step: "the calendar button" })).click()
    const findConfirm = () => within(oldDialog(), '[data-testid="scheduledConfirmationPrimaryAction"], [data-testid="scheduleConfirm"]')
    await waitFor(findConfirm, { step: "the Confirm button" })
    const isSet = await fillOldCalendar(at)
    await waitFor(isSet, { seconds: 5 }).catch(() => stop("date_refused"))
    if (isOff(findConfirm())) stop("date_refused")
    findConfirm().click()
  },
}

// ─── Steps ────────────────────────────────────────────────────────────────────

/** X shows "Your post was sent" with a link. Nice to have, and never waited for long */
const findPostAddress = async (account) => {
  const isOwn = (href) => new RegExp(`^/${account}/status/\\d+$`, "i").test(href)
  const link = account && await waitFor(() =>
    [...document.querySelectorAll('a[href*="/status/"]')].find((a) => isOwn(a.getAttribute("href")) && /^view$/i.test(a.innerText.trim())), { seconds: 5 }).catch(() => null)
  return link ? `https://x.com${link.getAttribute("href")}` : null
}

/** Without a time it is posted at once */
const sendOnX = async ({ parts, at, username }) => {
  const x = await waitFor(() => { xProblem(); return [NEW, OLD].find((w) => w.isHere() && w.findEditor()) }, { step: "the post box", seconds: 40 })

  // When X does not show a name there is nothing to compare
  const account = await waitFor(x.signedInAs, { seconds: 6 }).catch(() => null)
  if (account && account.toLowerCase() !== username.toLowerCase()) stop("wrong_account", account)

  for (const [i, { text, mediaUrls }] of parts.entries()) {
    if (i) await x.addPart(i)
    await writeText(() => x.findEditor(i), text, x === NEW ? ["type"] : ["paste", "type"])
    if (!mediaUrls.length) continue
    x.findEditor(i).focus()
    await attach(x.findFiles, mediaUrls, x.tilesOf && (() => x.tilesOf(i).length > 0))
    // X keeps the button off until every upload is done
    await waitForUpload(() => x.hasUploaded(mediaUrls.length, i) && x.findSubmit() && !isOff(x.findSubmit()), x.progress)
  }

  const ready = await waitFor(x.findSubmit, { step: "the Post button" })
  // X switches it off when the text is longer than this account may post
  await waitFor(() => !isOff(x.findSubmit()), { seconds: 8 }).catch(() => stop("text_refused"))
  const labelBefore = labelOf(ready)

  if (at) await x.chooseTime(at)
  // Every part must be there, in order, also after the trip to the calendar and back
  const isComplete = () => parts.every(({ text }, i) => wordsOf(textIn(x.findEditor(i))) === wordsOf(text)) && !x.findEditor(parts.length)
  await waitFor(isComplete, { seconds: 10 }).catch(() => stop("text_changed"))
  const result = await pressFinal(x.findSubmit, labelBefore, () => !x.findEditor(), { isNow: !at })
  return { ...result, account, url: result.state === "posted" ? await findPostAddress(account) : null }
}

globalThis.postflowSchedule = (post) => runSchedule(sendOnX, post)
