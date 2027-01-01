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
  state?: "held" | "posted" | "failed" | "unclear"
  url?: string | null
  detail?: string
  account?: string | null
  posts?: FoundPost[]
  post?: SeenPost
}

/** One X post as the browser shows it */
export interface SeenPost {
  author: { handle: string; name: string }
  text: string
  photos: string[]
  gifs: string[]
  /** Every video with its files, one for each size */
  videos: { duration: number; files: { bitrate: number; url: string }[] }[]
  /** One of its videos could not be found */
  hasVideo: boolean
}

/** A post somebody else wrote, as it was seen on the platform */
export interface FoundPost {
  url: string
  author: string
  text: string
  postedAt: string | null
  likes: number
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

/** Asked twice: a busy computer can miss the first answer, and "not installed" would send people looking for nothing */
const ping = async () => {
  const quick = await ask({ type: "PING" }, 1000)
  return quick.ok ? quick : ask({ type: "PING" }, 3000)
}

export const isExtensionInstalled = async () => Boolean((await ping()).ok)

/** False for an extension from before it could schedule, and on phones */
const extensionCan = async (feature: "SCHEDULE" | "PUBLISH" | "LEADS_FIND" | "READ_POSTS" | "READ_POST") =>
  (await ping()).can?.includes(feature) ?? false

export const canExtensionSchedule = () => extensionCan("SCHEDULE")
/** Posting at once, and threads. Both came with the same version */
export const canExtensionPublish = () => extensionCan("PUBLISH")
/** Older ones could also write messages. Nobody should keep one of those */
export const canExtensionFindLeads = () => extensionCan("LEADS_FIND")
export const canExtensionReadPosts = () => extensionCan("READ_POSTS")

export type ExtensionState = "ready" | "outdated" | "missing"

/** An old extension and none at all need different advice */
export const postReaderState = async (): Promise<ExtensionState> => {
  const { ok, can } = await ping()
  if (!ok) return "missing"
  return can?.includes("READ_VIDEO") ? "ready" : "outdated"
}

const READ_PROBLEMS: Record<string, (label: string) => string> = {
  signed_out: (label) => `You are not signed in to ${label}. Sign in on the tab that opened, then try again.`,
  check_needed: (label) => `${label} wants you to confirm it is you. Do that on the tab that opened, then try again.`,
  slow_down: (label) => `${label} asked us to slow down. Try again in an hour.`,
  no_post: (label) => `${label} did not show that post. It may be deleted or private.`,
}

const readProblem = (label: string, reason = "") =>
  new Error(READ_PROBLEMS[reason]?.(label) ?? `We could not read ${label}. Please try again.`)

/** Reads what a search shows, in a tab of its own. It does not click or write anything */
export const readPosts = async (platform: Platform, label: string, searches: string[]) => {
  const { ok, posts, reason } = await ask({ type: "READ_POSTS", platform, searches }, 90_000)
  if (ok && posts) return posts
  throw readProblem(label, reason)
}

/** Reads one X post with its pictures, which X shows only to people who are signed in */
export const readXPost = async (url: string) => {
  const postId = url.match(/\/status(?:es)?\/(\d+)/)?.[1] ?? ""
  const { ok, post, reason } = await ask({ type: "READ_POST", postId }, 90_000)
  if (ok && post) return post
  throw readProblem("X", reason)
}

/** Opens the Instagram window. What it does there is decided by the server */
export const openLeadRobot = async (code: string) => {
  // Opening a window can take this long on a busy computer
  const { ok, reason } = await ask({ type: "LEADS_START", code }, 45_000)
  if (!ok) throw new Error(PROBLEMS[reason ?? ""] ?? "The extension could not open Instagram. Reload this page, then try again.")
}

export const closeLeadRobot = () => ask({ type: "LEADS_STOP" }, 5000)

const PROBLEMS: Record<string, string> = {
  signed_out: "You are not signed in there. Sign in to the platform in this browser, then press Connect again.",
  needs_username: "We could not see which account you are signed in to. Type your username above, then press Connect again.",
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
  /** One, or every part of a thread */
  parts: { text: string; mediaUrls: string[] }[]
  /** Null when it has to go out at once */
  at: string | null
  username: string
}

export type HandoverResult =
  | { state: "held" | "posted"; account?: string | null; url?: string | null }
  | { state: "unclear" }
  | { state: "failed"; problem: string }

/** Longer than the extension works on one post, so it always answers first */
const SCHEDULE_TIMEOUT = 11 * 60_000

const explain = (label: string, job: HandoverJob, reason = "", detail = "") => {
  const problems: Record<string, string> = {
    signed_out: `You are not signed in to ${label}. Sign in on the tab that opened, then try again.`,
    check_needed: `${label} wants you to confirm it is you. Do that on the tab that opened, then try again.`,
    wrong_account: `This browser is signed in to ${label} as @${detail}, and this post is for @${job.username}. Switch accounts on ${label}, then try again.`,
    media: "The picture or video could not be added. Check your internet, then try again.",
    upload_stalled: `The picture or video stopped uploading to ${label}. Check your internet, then try again.`,
    text_refused: `${label} did not accept the text. It may be too long for your account.`,
    text_changed: `${label} did not take over the text correctly, so we stopped.`,
    date_refused: `${label} did not accept this date and time.`,
    date_unsure: `We could not be sure that ${label} understood the date, so we stopped.`,
    not_found: `We could not find ${detail} on ${label}. The page may have changed.`,
    not_loaded: `${label} did not open. Check your connection.`,
    too_slow: `Uploading to ${label} took too long. Try again when your internet is faster, or use a smaller video.`,
    page_left: `The ${label} tab was closed or changed before we were done.`,
    busy: "Another post is being handed over right now. Wait until it is done.",
    extension_reloaded: "The extension was updated. Reload this page, then try again.",
  }
  return problems[reason] ?? "The extension could not do this."
}

/** Fills in the platform's scheduler in a tab of its own, on this computer */
export const scheduleWithExtension = async (platform: Platform, label: string, job: HandoverJob): Promise<HandoverResult> => {
  const { state, reason, detail, account, url } = await ask({ type: "SCHEDULE", platform, post: job }, SCHEDULE_TIMEOUT)
  if (state === "held" || state === "posted") return { state, account, url }
  // These were refused before anything was opened
  if (state === "failed" || reason === "extension_reloaded") return { state: "failed", problem: explain(label, job, reason, detail) }
  // No answer at all proves nothing, so it may be there
  return { state: "unclear" }
}
