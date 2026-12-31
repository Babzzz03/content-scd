const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

const { importPost, parsePostId, readText, ImportError } = require('../xImport.service')

const ID = '1790000000000000001'
const LINK = `https://x.com/ada/status/${ID}`
const post = (extra) => ({ __typename: 'Tweet', text: 'Hello', user: { name: 'Ada', screen_name: 'ada' }, ...extra })
const photo = (n, extra) => ({ type: 'photo', media_url_https: `https://pbs.twimg.com/media/${n}.jpg`, ...extra })
const jpg = () => ({ headers: { 'content-type': 'image/jpeg' }, data: Buffer.from('jpg') })

let calls
const answer = (data, onPhoto = jpg) => {
  axios.get = async (url, opts) => {
    calls.push({ url, opts })
    return url.includes('syndication') ? { data } : onPhoto(url)
  }
}
const failWith = (status) => { axios.get = async () => { throw Object.assign(new Error('no'), { response: { status } }) } }

beforeEach(() => { calls = [] })

test('every shape of post link gives the same id', () => {
  for (const link of [
    LINK, `x.com/ada/status/${ID}`, ` https://twitter.com/ada/status/${ID}?s=20&t=abc `, `https://mobile.twitter.com/ada/status/${ID}/photo/1`,
    `https://www.x.com/i/web/status/${ID}`, `https://x.com/i/status/${ID}#m`, `http://twitter.com/ada/statuses/${ID}`,
  ]) assert.equal(parsePostId(link), ID, link)
})

test('anything that is not one X post is refused before a request is made', async () => {
  answer(post())
  for (const link of [
    '', null, 'hello there', 'https://x.com/ada', 'https://x.com/ada/status/abc', `https://x.com/ada/status/${ID}abc`,
    `https://x.com.evil.com/ada/status/${ID}`, `https://evilx.com/a/status/${ID}`, `https://evil.com/?u=x.com/ada/status/${ID}`,
    `https://x.com@169.254.169.254/ada/status/${ID}`,
  ]) await assert.rejects(importPost(link), ImportError, String(link))
  assert.equal(calls.length, 0)
})

test('links are written out, photo links go, and escaped characters come back', () => {
  assert.equal(readText({
    text: 'Fish &amp; chips &lt;3 &amp;lt;\n\nhttps://t.co/aaa https://t.co/bbb',
    entities: { urls: [{ url: 'https://t.co/aaa', expanded_url: 'https://shop.ng/menu' }], media: [{ url: 'https://t.co/bbb' }] },
  }), 'Fish & chips <3 &lt;\n\nhttps://shop.ng/menu')
})

test('a reply loses the names it answers, even after an emoji', () => {
  assert.equal(readText({ text: '@ada @bo 🎂 Happy day', display_text_range: [9, 20] }), '🎂 Happy day')
  assert.equal(readText({ text: '🎂🎂 cake', display_text_range: [3, 7] }), 'cake')
})

test('the words, the author and every photo come back in order', async () => {
  answer(post({ mediaDetails: [photo('one'), photo('two')] }), (url) => ({ ...jpg(), data: Buffer.from(url) }))
  const result = await importPost(LINK)
  assert.equal(result.text, 'Hello')
  assert.equal(result.url, LINK)
  assert.deepEqual(result.author, { name: 'Ada', handle: 'ada' })
  assert.deepEqual(result.photos.map((p) => p.name), [`x-${ID}-1.jpg`, `x-${ID}-2.jpg`])
  assert.deepEqual(result.photos.map((p) => Buffer.from(p.dataUrl.split(',')[1], 'base64').toString()), [
    'https://pbs.twimg.com/media/one.jpg?name=large', 'https://pbs.twimg.com/media/two.jpg?name=large',
  ])
  assert.deepEqual([result.missingPhotos, result.hasVideo, result.isCut], [0, false, false])
})

test('a photo that fails is counted and does not lose the rest', async () => {
  answer(post({ mediaDetails: [photo('one'), photo('two')] }), (url) => {
    if (url.includes('one')) throw new Error('timeout')
    return jpg()
  })
  const result = await importPost(LINK)
  assert.equal(result.photos.length, 1)
  assert.equal(result.missingPhotos, 1)
})

test('photos are only fetched from X, and only real pictures are kept', async () => {
  answer(post({ mediaDetails: [photo('a', { media_url_https: 'http://169.254.169.254/x' }), photo('b', { media_url_https: 'https://pbs.twimg.com.evil.com/x.jpg' })] }))
  assert.equal((await importPost(LINK)).missingPhotos, 2)
  // The post itself, and nothing for either photo
  assert.equal(calls.length, 1)
  answer(post({ mediaDetails: [photo('c')] }), () => ({ headers: { 'content-type': 'text/html' }, data: Buffer.from('no') }))
  assert.equal((await importPost(LINK)).missingPhotos, 1)
})

test('a video and a shortened long post are both reported', async () => {
  answer(post({ mediaDetails: [{ type: 'video', media_url_https: 'https://pbs.twimg.com/poster.jpg' }], note_tweet: { id: 'x' } }))
  const result = await importPost(LINK)
  assert.deepEqual([result.photos.length, result.missingPhotos, result.hasVideo, result.isCut], [0, 0, true, true])
})

test('a removed post and a busy X give clear messages', async () => {
  answer({ __typename: 'TweetTombstone', tombstone: {} })
  await assert.rejects(importPost(LINK), { status: 404 })
  answer({})
  await assert.rejects(importPost(LINK), { status: 404 })
  failWith(404)
  await assert.rejects(importPost(LINK), { status: 404 })
  failWith(429)
  await assert.rejects(importPost(LINK), { status: 429 })
  failWith(500)
  await assert.rejects(importPost(LINK), (err) => err instanceof ImportError && err.status === 502)
})

// What publish.x.com really answered, with the tracking parameters cut
const embed = (html) => ({ author_name: 'The Ellen Show', author_url: 'https://x.com/TheEllenShow', html: `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">${html}</p>&mdash; The Ellen Show (@TheEllenShow)</blockquote>` })
const refuseFull = (data) => {
  axios.get = async (url) => {
    calls.push(url)
    if (url.includes('syndication')) throw Object.assign(new Error('Forbidden'), { response: { status: 403 } })
    return { data }
  }
}

test('when X refuses the full post, the words still come and the hidden photo is reported', async () => {
  refuseFull(embed('If only Bradley&#39;s arm was longer.<br>Best photo &amp;lt; ever. <a href="https://x.com/hashtag/oscars">#oscars</a> <a href="http://t.co/C9U5NOtGap">pic.twitter.com/C9U5NOtGap</a>'))
  const result = await importPost(LINK)
  assert.equal(result.text, "If only Bradley's arm was longer.\nBest photo &lt; ever. #oscars")
  assert.equal(result.url, `https://x.com/TheEllenShow/status/${ID}`)
  assert.deepEqual([result.author.handle, result.photos, result.hasHiddenMedia, result.isCut], ['TheEllenShow', [], true, false])
  refuseFull(embed('just setting up my twttr'))
  assert.equal((await importPost(LINK)).hasHiddenMedia, false)
})

test('a removed post is not asked for a second time', async () => {
  answer({ __typename: 'TweetTombstone' })
  await assert.rejects(importPost(LINK), { status: 404 })
  assert.equal(calls.length, 1)
  refuseFull({ html: '' })
  await assert.rejects(importPost(LINK), { status: 404 })
})
