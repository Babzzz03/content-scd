/**
 * X: read one post, with its photos and videos, as the signed-in user sees it.
 *
 * Opens the post once, like a person following a link, and listens to the data
 * X's own page loads. The page itself is no use for this: a video there plays
 * from a blob address that cannot be saved.
 */
const logger = require('../../../../src/utils/logger')

const WAIT_MS = 30_000

/** X nests the post differently from page to page, so look for its id instead of a fixed path. */
const findPost = (node, id) => {
  if (!node || typeof node !== 'object') return null
  if (node.rest_id === id && node.legacy?.full_text !== undefined) return node
  for (const value of Object.values(node)) {
    const found = findPost(value, id)
    if (found) return found
  }
  return null
}

/** The same shape the public embed data has, so both are read by the same code. */
const toEmbedShape = ({ legacy, core, note_tweet: note }) => {
  const long = note?.note_tweet_results?.result
  const author = core?.user_results?.result || {}
  return {
    __typename: 'Tweet',
    text: long?.text ?? legacy.full_text,
    display_text_range: long?.text ? undefined : legacy.display_text_range,
    entities: { media: legacy.entities?.media, urls: long?.entity_set?.urls ?? legacy.entities?.urls },
    user: { name: author.core?.name ?? author.legacy?.name, screen_name: author.core?.screen_name ?? author.legacy?.screen_name },
    mediaDetails: legacy.extended_entities?.media || [],
  }
}

const readPost = async (page, { postId, waitMs = WAIT_MS }) => {
  let onFound
  const found = new Promise((resolve) => { onFound = resolve })
  const listen = async (response) => {
    if (!/\/graphql\/[^/]+\/Tweet(Detail|ResultByRestId)/.test(response.url())) return
    if (response.status() === 429) return logger.warn('X: rate limited while reading a post', { postId })
    const post = findPost(await response.json().catch(() => null), postId)
    if (post) onFound(post)
  }
  page.on('response', listen)

  let timer
  try {
    await page.goto(`https://x.com/i/status/${postId}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    const post = await Promise.race([found, new Promise((resolve) => { timer = setTimeout(resolve, waitMs, null) })])
    if (!post) logger.warn('X: the post did not load', { postId, url: page.url() })
    // Not an error: a deleted post must not count against the account
    return { post: post && toEmbedShape(post) }
  } finally {
    clearTimeout(timer)
    page.off('response', listen)
  }
}

module.exports = { readPost, findPost, toEmbedShape }
