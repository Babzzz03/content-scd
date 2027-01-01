// The lead robot, in a window of its own on instagram.com. It finds leads on public
// pages and never writes to anybody. PostFlow's server decides every step and keeps
// count of the limits. This file only carries the questions and answers between that
// window and the server.
//
// What is going on is kept in session storage, because Chrome puts this worker to
// sleep between two steps.

const ROBOT_START_URL = "https://www.instagram.com/"
const ROBOT_FILES = ["schedulers/page.js", "readers/instagram-public.js", "leads/instagram.js"]

const getRobot = async () => (await chrome.storage.session.get("robot")).robot ?? null
const saveRobot = (robot) => chrome.storage.session.set({ robot })
const forgetRobot = () => chrome.storage.session.remove("robot")

const tellServer = async (robot, answer) => {
  const res = await fetch(`${POSTFLOW.api}/leads/robot/step`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...answer, code: robot.code, step: robot.step }),
    signal: AbortSignal.timeout(60_000),
  })
  const body = await res.json()
  if (res.ok) return body.data
  // Refused for good. Only a server in trouble is worth asking again
  if (res.status < 500 && res.status !== 429) return { do: "done", isProblem: true, message: body.error }
  throw new Error(body.error)
}

// ─── The window ───────────────────────────────────────────────────────────────

const closeRobot = async () => {
  const robot = await getRobot()
  await forgetRobot()
  if (robot) await chrome.windows.remove(robot.windowId).catch(() => { /* already closed */ })
}

const startRobot = async ({ code }) => {
  if (typeof code !== "string" || !code) return { ok: false, reason: "bad_request" }
  await closeRobot()
  const { id, tabs } = await chrome.windows.create({ url: "about:blank", type: "normal", width: 1280, height: 860, focused: true })
  // Saved before Instagram loads, or its first page could come too early
  await saveRobot({ code, step: 0, windowId: id, tabId: tabs[0].id })
  await chrome.tabs.update(tabs[0].id, { url: ROBOT_START_URL })
  return { ok: true }
}

chrome.tabs.onUpdated.addListener(async (tabId, { status }, tab) => {
  if (status !== "complete" || !tab.url?.startsWith(ROBOT_START_URL)) return
  if ((await getRobot())?.tabId !== tabId) return
  // Instagram also reports "complete" when only its address changes. The page is
  // still the same one then, with our script already in it
  const [{ result: isNew }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => { const isNew = !globalThis.postflowRobot; globalThis.postflowRobot = true; return isNew },
  })
  if (isNew) await chrome.scripting.executeScript({ target: { tabId }, files: ROBOT_FILES })
})

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const robot = await getRobot()
  if (robot?.tabId !== tabId) return
  await forgetRobot()
  await tellServer(robot, { isClosed: true }).catch(() => { /* the server notices the silence */ })
})

// ─── One step ─────────────────────────────────────────────────────────────────

const RETRIES = 5

/** Hands in what was done, and returns what to do next. */
const nextStep = async (answer, sender) => {
  const robot = await getRobot()
  if (!robot || sender.tab?.id !== robot.tabId) return { do: "done" }
  let task
  for (let attempt = 1; !task; attempt++) {
    try {
      task = await tellServer(robot, answer)
    } catch {
      // Asking again with the same number is safe: the server counts it once
      if (attempt >= RETRIES) task = { do: "done", isProblem: true, message: "PostFlow could not be reached, so we stopped." }
      else await new Promise((resolve) => setTimeout(resolve, attempt * 3000))
    }
  }
  if (task.do !== "done") {
    await saveRobot({ ...robot, step: task.step })
    return task
  }
  // After a problem the customer has something to do or to see there
  if (task.isProblem) await forgetRobot()
  else await closeRobot()
  return task
}
