/**
 * Talks to the PostFlow Connect browser extension (browser-extension/bridge.js).
 * The session cookie never comes through here: the extension sends it to the
 * server itself, and this page only hears how it went.
 */

interface ExtensionAnswer {
  ok: boolean
  reason?: string
  message?: string
  username?: string
}

const ask = (message: Record<string, string>, timeout: number) =>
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

export const isExtensionInstalled = async () => (await ask({ type: "PING" }, 1000)).ok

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
