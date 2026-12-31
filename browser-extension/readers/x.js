// The posts on one X search page, as they are shown. Loaded after schedulers/page.js

const readCount = (text = "") => {
  const [, number, unit] = text.replace(/,/g, "").match(/([\d.]+)\s*([KMB]?)/i) ?? []
  return Math.round(Number(number || 0) * ({ K: 1e3, M: 1e6, B: 1e9 }[unit?.toUpperCase()] ?? 1))
}

// X was rebuilt at the end of 2026. This is what a post looks like now, and
// readOldPost is what it was
const FIRST_POST_ID_MS = 1288834974657n

/** The number of a post holds the moment it was written, to the millisecond */
const writtenAt = (id) => new Date(Number((BigInt(id) >> 22n) + FIRST_POST_ID_MS)).toISOString()

const readPost = (article) => {
  const href = [...article.querySelectorAll('a[href*="/status/"]')].map((a) => a.getAttribute("href")).find((h) => /^\/\w+\/status\/\d+$/.test(h))
  const text = article.querySelector('[dir="auto"][lang]')?.innerText
  const isAdvert = [...article.querySelectorAll("span, div")].some((el) => !el.children.length && /^(ad|promoted)$/i.test(el.textContent.trim()))
  if (!href || !text || isAdvert) return null
  const [, author, , id] = href.split("/")
  return {
    url: `https://x.com${href}`, author, text, postedAt: writtenAt(id),
    likes: readCount(article.querySelector('[data-engagement-action="like"] button')?.getAttribute("aria-label")),
  }
}

const readOldPost = (article) => {
  const time = article.querySelector("time")
  const href = time?.closest('a[href*="/status/"]')?.getAttribute("href")
  const text = article.querySelector('[data-testid="tweetText"]')?.innerText
  // Advertisements have no time
  if (!href || !text) return null
  return {
    url: `https://x.com${href}`, author: href.split("/")[1], text, postedAt: time.dateTime,
    likes: readCount(article.querySelector('[data-testid="like"], [data-testid="unlike"]')?.innerText),
  }
}

globalThis.postflowRead = async () => {
  const problem = () => {
    if (/^\/(i\/(flow|jf)\/.*)?(login|signup|onboarding)/.test(location.pathname) || first('[role="dialog"][aria-label="Log in to X"], input[autocomplete="username"]')) return "signed_out"
    if (/^\/account\/access/.test(location.pathname) || first('iframe[src*="funcaptcha"], iframe[title*="captcha" i]')) return "check_needed"
    return null
  }
  const collected = () => [...document.querySelectorAll("article")].map((a) => readPost(a) ?? readOldPost(a)).filter(Boolean)
  await waitFor(() => problem() || collected().length || /no results for/i.test(document.querySelector("main")?.innerText ?? ""), { seconds: 30 }).catch(() => null)
  if (problem()) return { ok: false, reason: problem() }

  // X only keeps what is on the screen, so it is gathered while scrolling a little
  const posts = new Map()
  for (let screen = 0; screen < 3; screen++) {
    for (const post of collected()) posts.set(post.url, post)
    window.scrollBy(0, window.innerHeight * 0.9)
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
  for (const post of collected()) posts.set(post.url, post)
  return { ok: true, posts: [...posts.values()] }
}
