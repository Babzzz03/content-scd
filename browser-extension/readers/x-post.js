// One post on X, with its photos and GIFs. Loaded after schedulers/page.js
//
// A real video comes in hundreds of pieces and cannot be read from the page, so
// it is only reported.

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

  const videos = [...post.querySelectorAll("video")].map((v) => v.currentSrc || v.src)
  const isGif = (src) => /^https:\/\/video\.twimg\.com\/tweet_video\/[\w-]+\.mp4/.test(src)
  const handle = ownLink(post).getAttribute("href").split("/")[1]
  return {
    ok: true,
    post: {
      author: { handle, name: post.querySelector(`a[href="/${handle}"] [dir="auto"]`)?.innerText ?? handle },
      text: post.querySelector('[dir="auto"][lang], [data-testid="tweetText"]')?.innerText ?? "",
      photos: photosNow(),
      gifs: videos.filter(isGif),
      hasVideo: videos.some((src) => !isGif(src)),
    },
  }
}
