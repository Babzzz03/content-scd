// X's own scheduler, at https://x.com/compose/post
//
// The page behind the composer has a second text box of its own, so everything
// is looked up inside the dialog.

const xDialog = () => all('[role="dialog"]').at(-1)
const inDialog = (selector) => xDialog() && first(selector, xDialog())
const xButton = () => inDialog('[data-testid="tweetButton"]')

const xSignedInAs = () => {
  const switcher = first('[data-testid="SideNav_AccountSwitcher_Button"]')?.innerText.match(/@(\w+)/)?.[1]
  return switcher ?? first('a[data-testid="AppTabBar_Profile_Link"]')?.getAttribute("href")?.slice(1)
}

const xProblem = () => {
  if (/^\/(i\/flow\/)?(login|signup)|^\/$/.test(location.pathname) && first('[data-testid="loginButton"], input[autocomplete="username"], a[href="/login"]')) stop("signed_out")
  if (/^\/account\/access/.test(location.pathname) || first('iframe[src*="funcaptcha"], iframe[title*="captcha" i]')) stop("check_needed")
}

// ─── Date and time ────────────────────────────────────────────────────────────

/**
 * X shows a row of lists whose order depends on the language. What each one is
 * can be told from what it offers, which works in every language.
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
const findList = (kind) => all("select", xDialog()).find((list) => optionsOf(list).length && LISTS[kind](optionsOf(list)))

const chooseFromList = async (kind, wanted) => {
  const list = await waitFor(() => findList(kind), { step: `the ${kind} list` })
  const pick = () => {
    const options = optionsOf(list)
    return kind === "half" ? options[wanted] : options.find((o) => Number(o.value) === wanted)
  }
  const option = pick() ?? stop("date_refused")
  if (list.value !== option.value) setValue(list, option.value)
}

const chooseTime = async (at) => {
  const day = first('input[type="date"]', xDialog())
  const time = first('input[type="time"]', xDialog())
  if (day && time) {
    setValue(day, isoDate(at))
    setValue(time, isoTime(at))
    return () => first('input[type="date"]', xDialog())?.value === isoDate(at) && first('input[type="time"]', xDialog())?.value.slice(0, 5) === isoTime(at)
  }

  const hasHalves = Boolean(findList("half"))
  const hour = hasHalves ? at.getHours() % 12 || 12 : at.getHours()
  // Year and month first, because the days on offer depend on them
  const wanted = { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate(), hour, minute: at.getMinutes() }
  for (const [kind, value] of Object.entries(wanted)) await chooseFromList(kind, value)
  if (hasHalves) await chooseFromList("half", at.getHours() < 12 ? 0 : 1)

  return () => Object.entries(wanted).every(([kind, value]) => Number(findList(kind)?.value) === value) &&
    (!hasHalves || findList("half")?.selectedIndex === [...findList("half").options].indexOf(optionsOf(findList("half"))[at.getHours() < 12 ? 0 : 1]))
}

// ─── Steps ────────────────────────────────────────────────────────────────────

const scheduleOnX = async ({ text, mediaUrls, at, username }) => {
  const findEditor = () => { xProblem(); return inDialog('[data-testid="tweetTextarea_0"]') }
  await waitFor(findEditor, { step: "the post box", seconds: 40 })

  // On a narrow window X does not show the name. Then there is nothing to compare
  const account = await waitFor(xSignedInAs, { seconds: 6 }).catch(() => null)
  if (account && account.toLowerCase() !== username.toLowerCase()) stop("wrong_account", account)

  await writeText(findEditor, text, ["paste", "type"])
  if (mediaUrls.length) {
    await attach(() => xDialog()?.querySelector('input[data-testid="fileInput"]'), mediaUrls)
    // X keeps the button off until every upload is done
    await waitFor(() => inDialog('[data-testid="attachments"]') && !inDialog('[role="progressbar"][aria-valuenow]:not([aria-valuenow="100"])') && xButton() && !isOff(xButton()), { step: "the uploaded pictures", seconds: 90 })
  }

  const ready = await waitFor(xButton, { step: "the Post button" })
  // X switches it off when the text is longer than this account may post
  await waitFor(() => !isOff(xButton()), { seconds: 8 }).catch(() => stop("text_refused"))
  const labelBefore = labelOf(ready)

  ;(await waitFor(() => inDialog('[data-testid="scheduleOption"]'), { step: "the calendar button" })).click()
  const findConfirm = () => inDialog('[data-testid="scheduledConfirmationPrimaryAction"], [data-testid="scheduleConfirm"]')
  await waitFor(findConfirm, { step: "the Confirm button" })
  const isSet = await chooseTime(at)
  await waitFor(isSet, { seconds: 5 }).catch(() => stop("date_refused"))
  if (isOff(findConfirm())) stop("date_refused")
  findConfirm().click()

  // The text must have survived the trip to the calendar and back
  await waitFor(() => wordsOf(findEditor()?.innerText ?? "") === wordsOf(text), { seconds: 10 }).catch(() => stop("text_changed"))
  const result = await pressFinal(xButton, labelBefore, () => !inDialog('[data-testid="tweetTextarea_0"]'))
  return { ...result, account }
}

globalThis.postflowSchedule = (post) => runSchedule(scheduleOnX, post)
