// Recent posts about a few topics on Instagram, to comment on by hand.
// Loaded after readers/instagram-public.js

// Each one is a page to open, and the customer is waiting
const MAX_PEOPLE = 6

const rest = () => new Promise((resolve) => setTimeout(resolve, 1500 + Math.random() * 1500))

const slugOf = (words) => words.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80)

/** Topic pages show popular posts, which are often months old. What their makers posted last is worth a comment. */
globalThis.postflowRead = async (topics) => {
  const people = new Map()
  let answers = 0
  const read = async (path) => {
    if (answers++) await rest()
    const answer = await readPublic(path)
    return answer.status === 429 ? Promise.reject(new Error("slow_down")) : answer.posts
  }
  try {
    const lists = []
    for (const topic of topics.map(slugOf).filter(Boolean)) lists.push(await read(`/popular/${topic}/`))
    if (lists.every((list) => list === null)) return { ok: false, reason: "not_loaded" }
    // One of each topic in turn, so the first does not take every place
    const longest = Math.max(...lists.map((list) => list?.length ?? 0))
    for (let i = 0; i < longest; i++) for (const list of lists) if (list?.[i] && !people.has(list[i].username)) people.set(list[i].username, list[i])

    const posts = []
    for (const [username, { code }] of [...people].slice(0, MAX_PEOPLE)) {
      const own = (await read(`/p/${code}/`))?.filter((p) => p.username === username && p.caption) ?? []
      const [newest] = own.sort((a, b) => postedAt(b.code) - postedAt(a.code))
      if (newest) posts.push({ url: `https://www.instagram.com/p/${newest.code}/`, author: username, text: newest.caption, postedAt: new Date(postedAt(newest.code)).toISOString(), likes: 0 })
    }
    return { ok: true, posts }
  } catch (err) {
    if (err.message === "slow_down") return { ok: false, reason: "slow_down" }
    throw err
  }
}
