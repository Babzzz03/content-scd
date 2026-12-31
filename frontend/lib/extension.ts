/**
 * Talks to the PostFlow Connect browser extension (browser-extension/bridge.js).
 * The session cookie never comes through here: the extension sends it to the
 * server itself, and this page only hears how it went.
 */

import type { Platform } from "@/lib/types"

interface ExtensionAnswer {
  ok?: boolean
  reason?: string
  message?: string
  username?: string
  can?: string[]
  state?: "held" | "failed" | "unclear"
  detail?: string
  account?: string | null
}

const ask = (message: Record<string, unknown>, timeout: number) =>
  new Promise<ExtensionAnswer>((resolve) => {
    const id = crypto.randomUUID()
    const finish = (answer: ExtensionAnswer) => {
      window.removeEventListener("message", onMessage)
      clearTimeout(timer)
      resolve(answer)
    }
    const onMessage = ({ source, origin, data }: MessageEvent) => {
      if (source !== window || origin !== window.location.origin) return
      if (data?.from === "postflow-extension" && data.id === id) finish(data)
    }
    const timer = setTimeout(() => finish({ ok: false, reason: "no_answer" }), timeout)
    window.addEventListener("message", onMessage)
    window.postMessage({ ...message, from: "postflow-page", id }, window.location.origin)
  })

export const isExtensionInstalled = async () => Boolean((await ask({ type: "PING" }, 1000)).ok)

/** False for an extension from before it could schedule, and on phones */
export const canExtensionSchedule = async () =>
  (await ask({ type: "PING" }, 1000)).can?.includes("SCHEDULE") ?? false

const PROBLEMS: Record<string, string> = {
  signed_out: "You are not signed in there. Sign in to the platform in this browser, then press Connect again.",
  needs_username: "Please enter your username first, then press Connect again.",
  extension_reloaded: "The extension was updated. Reload this page, then try again.",
  unreachable: "The extension could not reach PostFlow. Please try again in a moment.",
}

/** Returns the name of the account that was connected */
export const sendToExtension = async (request: { platform: string; code: string; username: string }) => {
  // Longer than the extension's own time limits together
  const answer = await ask({ type: "CONNECT", ...request }, 35_000)
  if (!answer.ok) {
    throw new Error(answer.message ?? PROBLEMS[answer.reason ?? ""] ?? "The extension did not answer. Reload this page, then try again.")
  }
  return answer.username ?? request.username
}

// ─── The platform's own scheduler ─────────────────────────────────────────────

export interface HandoverJob {
  text: string
  mediaUrls: string[]
  at: string
  username: string
}

export type HandoverResult =
  | { state: "held"; account?: string | null }
  | { state: "unclear" }
  | { state: "failed"; problem: string }

/** Longer than the extension works on one post, so it always answers first */
const SCHEDULE_TIMEOUT = 200_000

const explain = (label: string, job: HandoverJob, reason = "", detail = "") => {
  const problems: Record<string, string> = {
    signed_out: `You are not signed in to ${label}. Sign in on the tab that opened, then try again.`,
    check_needed: `${label} wants you to confirm it is you. Do that on the tab that opened, then try again.`,
    wrong_account: `This browser is signed in to ${label} as @${detail}, and this post is for @${job.username}. Switch accounts on ${label}, then try again.`,
    media: "The picture or video could not be added.",
    text_refused: `${label} did not accept the text. It may be too long for your account.`,
    text_changed: `${label} did not take over the text correctly, so we stopped.`,
    date_refused: `${label} did not accept this date and time.`,
    date_unsure: `We could not be sure that ${label} understood the date, so we stopped.`,
    not_found: `We could not find ${detail} on ${label}. The page may have changed.`,
    not_loaded: `${label} did not open. Check your connection.`,
    too_slow: `${label} took too long.`,
    page_left: `The ${label} tab was closed or changed before we were done.`,
    busy: "Another post is being handed over right now. Wait until it is done.",
    extension_reloaded: "The extension was updated. Reload this page, then try again.",
  }
  return problems[reason] ?? "The extension could not do this."
}

/** Fills in the platform's scheduler in a tab of its own, on this computer */
export const scheduleWithExtension = async (platform: Platform, label: string, job: HandoverJob): Promise<HandoverResult> => {
  const { state, reason, detail, account } = await ask({ type: "SCHEDULE", platform, post: job }, SCHEDULE_TIMEOUT)
  if (state === "held") return { state, account }
  // These were refused before anything was opened
  if (state === "failed" || reason === "extension_reloaded") return { state: "failed", problem: explain(label, job, reason, detail) }
  // No answer at all proves nothing, so it may be there
  return { state: "unclear" }
}
