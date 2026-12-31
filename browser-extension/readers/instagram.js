// The posts under a few hashtags on Instagram. Loaded after schedulers/page.js

const mediaIn = (json) => ["recent", "top"]
  .flatMap((name) => json?.data?.[name]?.sections ?? json?.[name]?.sections ?? [])
  .flatMap((section) => section?.layout_content?.medias ?? [])
  .map((m) => m?.media ?? m)

globalThis.postflowRead = async (tags) => {
  if (/^\/(challenge|accounts\/suspended)/.test(location.pathname)) return { ok: false, reason: "check_needed" }
  const posts = new Map()
  for (const [i, tag] of tags.entries()) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 2000 + Math.random() * 2000))
    const res = await fetch(`https://www.instagram.com/api/v1/tags/web_info/?tag_name=${encodeURIComponent(tag)}`, {
      headers: { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest" }, credentials: "include",
    }).catch(() => null)
    const json = await res?.json().catch(() => null)
    const said = String(json?.message ?? "")
    if (/challenge|checkpoint/i.test(said)) return { ok: false, reason: "check_needed" }
    if (res?.status === 429 || /wait a few minutes/i.test(said)) return { ok: false, reason: "slow_down" }
    if (/login_required/i.test(said) || first('input[name="password"]')) return { ok: false, reason: "signed_out" }
    for (const media of mediaIn(json)) {
      if (!media?.code || !media.user?.username) continue
      posts.set(media.code, {
        url: `https://www.instagram.com/p/${media.code}/`, author: media.user.username, text: media.caption?.text ?? "",
        postedAt: media.taken_at ? new Date(media.taken_at * 1000).toISOString() : null, likes: media.like_count ?? 0,
      })
    }
  }
  return { ok: true, posts: [...posts.values()].slice(0, 100) }
}
