// Instagram's public pages: what anybody can see without an account. Used to find
// leads and to find posts to comment on.
//
// Instagram closed its data addresses (/api/v1/...) on 1 January 2027. These
// pages hold the same posts, written into the page itself.

// The posts about a topic, and one post with the latest others of its maker
const PUBLIC_PAGE = /^\/(popular\/[a-z0-9-]{1,80}|p\/[\w-]{5,40})\/$/

/** The posts written into a page. A post is known by what it is: its place moves. */
const postsIn = (html) => {
  const posts = new Map()
  const walk = (value) => {
    if (!value || typeof value !== "object") return
    if (typeof value.code === "string" && value.user?.username) {
      const known = posts.get(value.code)
      posts.set(value.code, {
        code: value.code,
        username: value.user.username,
        name: value.user.full_name ?? known?.name ?? "",
        isVerified: value.user.is_verified ?? known?.isVerified ?? false,
        caption: (value.caption?.text ?? known?.caption ?? "").slice(0, 800),
      })
    }
    Object.values(value).forEach(walk)
  }
  for (const [, text] of html.matchAll(/<script type="application\/json"[^>]*>(.*?)<\/script>/gs)) {
    try {
      if (text.includes('"username"')) walk(JSON.parse(text))
    } catch { /* not the part we need */ }
  }
  return [...posts.values()].slice(0, 60)
}

/**
 * Anybody can open these. Asked for without cookies, so looking for leads is
 * never connected with the customer's own account.
 */
const readPublic = async (path) => {
  if (!PUBLIC_PAGE.test(path)) return { status: 0, posts: null, note: "not allowed" }
  try {
    const res = await fetch(`https://www.instagram.com${path}`, { credentials: "omit", headers: { Accept: "text/html" }, signal: AbortSignal.timeout(30_000) })
    if (new URL(res.url).pathname.startsWith("/accounts/")) return { status: res.status, posts: null, note: "asked to sign in" }
    return { status: res.status, posts: res.ok ? postsIn(await res.text()) : null, note: "" }
  } catch (err) {
    return { status: 0, posts: null, note: err.message }
  }
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

/** The code of a post holds its number, and that holds the moment it was made. */
const postedAt = (code) => {
  const number = [...code.slice(0, 11)].reduce((sum, letter) => sum * 64n + BigInt(LETTERS.indexOf(letter)), 0n)
  return Number((number >> 23n) + 1314220021721n)
}
