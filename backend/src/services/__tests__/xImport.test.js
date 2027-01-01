const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

const { PassThrough, Readable, Writable } = require('stream')
const { importPost, importSeen, sendVideo, pickVideo, parsePostId, readText, ImportError } = require('../xImport.service')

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
  assert.deepEqual(result.media.map((p) => p.name), [`x-${ID}-1.jpg`, `x-${ID}-2.jpg`])
  assert.deepEqual(result.media.map((p) => Buffer.from(p.dataUrl.split(',')[1], 'base64').toString()), [
    'https://pbs.twimg.com/media/one.jpg?name=large', 'https://pbs.twimg.com/media/two.jpg?name=large',
  ])
  assert.deepEqual([result.missingMedia, result.isCut], [0, false])
})

test('a photo that fails is counted and does not lose the rest', async () => {
  answer(post({ mediaDetails: [photo('one'), photo('two')] }), (url) => {
    if (url.includes('one')) throw new Error('timeout')
    return jpg()
  })
  const result = await importPost(LINK)
  assert.equal(result.media.length, 1)
  assert.equal(result.missingMedia, 1)
})

test('photos are only fetched from X, and only real pictures are kept', async () => {
  answer(post({ mediaDetails: [photo('a', { media_url_https: 'http://169.254.169.254/x' }), photo('b', { media_url_https: 'https://pbs.twimg.com.evil.com/x.jpg' })] }))
  assert.equal((await importPost(LINK)).missingMedia, 2)
  // The post itself, and nothing for either photo
  assert.equal(calls.length, 1)
  answer(post({ mediaDetails: [photo('c')] }), () => ({ headers: { 'content-type': 'text/html' }, data: Buffer.from('no') }))
  assert.equal((await importPost(LINK)).missingMedia, 1)
})

const video = (variants, seconds = 10) => ({ type: 'video', media_url_https: 'https://pbs.twimg.com/poster.jpg', video_info: { duration_millis: seconds * 1000, variants } })
const mp4 = (name, bitrate) => ({ content_type: 'video/mp4', bitrate, url: `https://video.twimg.com/${name}.mp4` })

test('photos and videos keep the order of the post, and a cut long post is reported', async () => {
  answer(post({ note_tweet: { id: 'x' }, mediaDetails: [
    video([{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' }, mp4('small', 256000), mp4('best', 2176000)], 12),
    photo('one'), { ...video([mp4('gif', 0)], 0), type: 'animated_gif' },
  ] }))
  const result = await importPost(LINK)
  assert.deepEqual(result.media.map((m) => [m.kind, m.url]), [['video', 'https://video.twimg.com/best.mp4'], ['photo', undefined], ['video', 'https://video.twimg.com/gif.mp4']])
  assert.deepEqual([result.media[0].seconds, result.media[0].name, result.missingMedia, result.isCut], [12, `x-${ID}-1.mp4`, 0, true])
})

test('a long video comes in a smaller size, and one that can never fit is reported', async () => {
  const sizes = [mp4('small', 256000), mp4('best', 8000000)]
  assert.match(pickVideo(video(sizes, 600), 'v').url, /small/)
  answer(post({ mediaDetails: [video(sizes, 7200)] }))
  assert.equal((await importPost(LINK)).missingMedia, 1)
})

const response = () => Object.assign(new Writable({ write(chunk, _e, done) { this.body = Buffer.concat([this.body, chunk]); done() } }), { body: Buffer.alloc(0), headers: {}, set(k, v) { this.headers[k] = v } })

test('a video is passed on, from X only and within the size limit', async () => {
  const give = (headers) => { axios.get = async (url) => { calls.push(url); return { headers, data: Readable.from([Buffer.from('mp'), Buffer.from('4')]) } } }
  give({ 'content-type': 'video/mp4', 'content-length': '3' })
  const res = response()
  await sendVideo('https://video.twimg.com/v/best.mp4?tag=12', res)
  assert.deepEqual([res.body.toString(), res.headers['Content-Length']], ['mp4', '3'])
  calls = []
  for (const url of [undefined, 'http://video.twimg.com/a.mp4', 'https://video.twimg.com.evil.com/a.mp4', 'https://video.twimg.com@169.254.169.254/a.mp4', 'https://video.twimg.com:8443/a.mp4', 'https://video.twimg.com/a.m3u8']) {
    await assert.rejects(sendVideo(url, response()), { status: 404 }, String(url))
  }
  assert.equal(calls.length, 0)
  give({ 'content-type': 'video/mp4', 'content-length': String(10 ** 9) })
  await assert.rejects(sendVideo('https://video.twimg.com/a.mp4', response()), /too big/)
  give({ 'content-type': 'text/html' })
  await assert.rejects(sendVideo('https://video.twimg.com/a.mp4', response()), ImportError)
})

test('what the browser saw is used, but files only ever come from X', async () => {
  const asked = []
  axios.get = async (url) => {
    asked.push(url)
    return { data: Buffer.from('x'), headers: { 'content-type': 'image/jpeg' } }
  }
  const seen = {
    author: { handle: 'ada', name: 'Ada' }, text: 'A &amp; B stays as it was typed ',
    photos: ['https://pbs.twimg.com/media/Abc?format=jpg&name=large', 'https://evil.example/a.jpg', 'http://169.254.169.254/x', 5],
    gifs: ['https://video.twimg.com/tweet_video/a.mp4'], hasVideo: true,
  }
  const post = await importSeen('https://x.com/ada/status/123', seen)
  assert.deepEqual(asked, ['https://pbs.twimg.com/media/Abc?format=jpg&name=large'])
  assert.equal(post.text, 'A &amp; B stays as it was typed')
  assert.deepEqual([post.media.map((m) => m.kind), post.missingMedia, post.hasVideo], [['photo', 'video'], 2, true])
  for (const handle of ['', 'a/../b', undefined]) await assert.rejects(importSeen('https://x.com/ada/status/123', { author: { handle } }), ImportError)
  await assert.rejects(importSeen('https://evil.example/status/123', seen), ImportError)
})

test('a video the browser saw comes in its best size, and only from X', async () => {
  const seen = { author: { handle: 'ada' }, text: 'hi', videos: [
    { duration: 3590, files: [{ bitrate: 632000, url: 'https://video.twimg.com/amplify_video/1/s.mp4?tag=29' }, { bitrate: 950000, url: 'https://video.twimg.com/amplify_video/1/b.mp4?tag=29' }] },
    { duration: 10, files: [{ bitrate: 1, url: 'https://evil.example/a.mp4' }, null] },
    null,
  ] }
  const post = await importSeen('https://x.com/ada/status/123', seen)
  assert.deepEqual(post.media, [{ kind: 'video', name: 'x-123-1.mp4', url: 'https://video.twimg.com/amplify_video/1/b.mp4?tag=29', seconds: 4 }])
  assert.equal(post.missingMedia, 2)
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
  assert.deepEqual([result.author.handle, result.media, result.hasHiddenMedia, result.isCut], ['TheEllenShow', [], true, false])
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

test('a photo is asked for again when the connection fails, but not when X says no', async () => {
  const seen = { author: { handle: 'ada' }, text: 'hi', photos: ['https://pbs.twimg.com/media/A1?format=jpg&name=small'] }
  let calls = 0
  axios.get = async () => {
    if (++calls < 3) throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })
    return { headers: { 'content-type': 'image/jpeg' }, data: Buffer.from('x') }
  }
  assert.equal((await importSeen('https://x.com/ada/status/123', seen)).media.length, 1)
  assert.equal(calls, 3)

  calls = 0
  axios.get = async () => { calls++; throw Object.assign(new Error('no'), { code: 'ERR_BAD_REQUEST', response: { status: 404 } }) }
  assert.equal((await importSeen('https://x.com/ada/status/123', seen)).missingMedia, 1)
  assert.equal(calls, 1)
})

test('a GIF or video is asked for again when the connection fails', async () => {
  let calls = 0
  axios.get = async () => {
    if (++calls < 2) throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })
    return { headers: { 'content-type': 'video/mp4' }, data: Readable.from([Buffer.from('mp4')]) }
  }
  const res = Object.assign(new PassThrough(), { set() {} })
  await sendVideo('https://video.twimg.com/tweet_video/A.mp4', res)
  assert.equal(calls, 2)
  assert.equal(String(res.read()), 'mp4')
})

test('short links are written out by asking X only, and stay when X does not say', async () => {
  const asked = []
  axios.get = async (url, opts) => {
    asked.push([url, opts.maxRedirects])
    if (url.endsWith('/good')) return { headers: { location: 'https://github.com/a/long-name' } }
    if (url.endsWith('/odd')) return { headers: { location: 'javascript:alert(1)' } }
    throw Object.assign(new Error('no'), { code: 'ETIMEDOUT' })
  }
  const text = '1. https://t.co/good (Parts)\n2. https://t.co/odd\n3. https://t.co/slow https://t.co/good'
  const result = await importSeen(LINK, { author: { handle: 'ada' }, text })
  assert.equal(result.text, '1. https://github.com/a/long-name (Parts)\n2. https://t.co/odd\n3. https://t.co/slow https://github.com/a/long-name')
  assert.deepEqual(asked, [['https://t.co/good', 0], ['https://t.co/odd', 0], ['https://t.co/slow', 0]])
})
