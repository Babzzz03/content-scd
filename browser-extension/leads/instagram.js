// The hands of the lead robot, inside instagram.com. Does the one step it is
// given and reports back, until it hears "done". Loaded after schedulers/page.js
// and readers/instagram-public.js.
//
// It can read public pages, without the customer's account, and it can wait. It has
// no way to click, type, or open messages: customers write to people themselves.

// ─── What Instagram is telling us ─────────────────────────────────────────────

const findWarning = () => {
  const dialogs = all('[role="dialog"]').map((d) => d.innerText).join(" ")
  if (/^\/(challenge|accounts\/suspended)/.test(location.pathname) || /confirm that it'?s you|we need to confirm|help us confirm/i.test(`${document.title} ${dialogs}`)) return "checkpoint"
  if (/try again later|we (restrict|limit) (certain|how often)|action (was )?blocked|temporarily blocked/i.test(dialogs)) return "blocked"
  return null
}

// ─── The steps ────────────────────────────────────────────────────────────────

const DO = {
  get: ({ path }) => readPublic(path),
  wait: ({ ms }) => new Promise((resolve) => setTimeout(resolve, ms, {})),
}

const runRobot = async () => {
  // Built in stages, and a warning comes late. So wait for something inside the page
  await waitFor(() => findWarning() || first("main a[href], main svg, input"), { seconds: 20 }).catch(() => null)
  let answer = { isNewPage: true }
  for (;;) {
    const task = await chrome.runtime.sendMessage({ type: "ROBOT_STEP", answer: { ...answer, warning: findWarning() } })
    if (!DO[task.do]) return
    answer = await DO[task.do](task)
  }
}

runRobot()
