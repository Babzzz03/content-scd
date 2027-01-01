// One post on X, with its photos, GIFs and videos. Loaded after schedulers/page.js
//
// A playing video comes in hundreds of pieces. The page as X sends it also lists
// the whole files, one for each size, so that is where a video is looked up.

/** The files of one video in the page's own data, or null when X does not list them. */
const videoFiles = (data, mediaId) => {
  const files = [...data.matchAll(new RegExp(`\\{[^{}]*/${mediaId}/[^{}]*\\.mp4[^{}]*\\}`, "g"))].flatMap(([entry]) => {
    try {
      const { bitrate = 0, url } = JSON.parse(entry)
      return [{ bitrate, url }]
    } catch {
      return []
    }
  })
  if (!files.length) return null
  // Never past the end of a list, or it could be the length of the video before
  const duration = data.match(new RegExp(`"duration_millis":(\\d+)[^\\]]*?/${mediaId}/`))?.[1]
  return { duration: Number(duration ?? 0), files }
}

/** X writes its data as text inside text, so quotes and slashes arrive escaped. */
const readPageData = async () => {
  const html = await (await fetch(location.href, { signal: AbortSignal.timeout(20_000) })).text()
  return html.replace(/\\+u0026/g, "&").replace(/\\+(["/])/g, "$1")
}

/** X cuts long links short on the screen. The address behind them is whole. */
const textWithLinks = (el) => {
  if (!el) return ""
  let text = el.innerText
  let from = 0
  for (const link of el.querySelectorAll('a[href^="https://t.co/"]')) {
    const shown = link.innerText
    const at = shown ? text.indexOf(shown, from) : -1
    if (at < 0) continue
    text = text.slice(0, at) + link.href + text.slice(at + shown.length)
    from = at + link.href.length
  }
  return text
}

globalThis.postflowRead = async (id) => {
  const problem = () => {
    if (/^\/(i\/(flow|jf)\/.*)?(login|signup|onboarding)/.test(location.pathname) || first('[role="dialog"][aria-label="Log in to X"], input[autocomplete="username"]')) return "signed_out"
    if (/^\/account\/access/.test(location.pathname) || first('iframe[src*="funcaptcha"], iframe[title*="captcha" i]')) return "check_needed"
    return null
  }
  // Its own address and nothing behind it. Answers below link to it as well, but not first
  const ownLink = (article) => [...article.querySelectorAll('a[href*="/status/"]')].find((a) => new RegExp(`^/\\w+/status/${id}$`).test(a.getAttribute("href")))
  const find = () => [...document.querySelectorAll("article")].find(ownLink)
  const post = await waitFor(() => problem() || find(), { seconds: 30 }).catch(() => null)
  if (problem()) return { ok: false, reason: problem() }
  if (!post) return { ok: false, reason: "no_post" }

  // Only this post's own pictures. A quoted post has pictures of its own
  const photosNow = () => [...new Set([...post.querySelectorAll(`a[href*="/status/${id}/photo/"] img`)].map((img) => img.src).filter((src) => src.startsWith("https://pbs.twimg.com/media/")))]
  // Pictures come a moment after the words, and a post without any looks the same until then
  await waitFor(() => photosNow().length || post.querySelector("video"), { seconds: 6 }).catch(() => null)

  const players = [...post.querySelectorAll("video")]
  const sourceOf = (v) => v.currentSrc || v.src
  const isGif = (src) => /^https:\/\/video\.twimg\.com\/tweet_video\/[\w-]+\.mp4/.test(src)
  const realVideos = players.filter((v) => !isGif(sourceOf(v)))
  const data = realVideos.length ? await readPageData().catch(() => "") : ""
  // The still picture carries the number of the video it belongs to
  const videos = realVideos.map((v) => {
    const mediaId = v.poster.match(/\/(?:amplify|ext_tw)_video_thumb\/(\d+)\//)?.[1]
    return mediaId ? videoFiles(data, mediaId) : null
  })
  const handle = ownLink(post).getAttribute("href").split("/")[1]
  return {
    ok: true,
    post: {
      author: { handle, name: post.querySelector(`a[href="/${handle}"] [dir="auto"]`)?.innerText ?? handle },
      text: textWithLinks(post.querySelector('[dir="auto"][lang], [data-testid="tweetText"]')),
      photos: photosNow(),
      gifs: players.map(sourceOf).filter(isGif),
      videos: videos.filter(Boolean),
      // One that could not be found. The customer hears about it
      hasVideo: videos.includes(null),
    },
  }
}
