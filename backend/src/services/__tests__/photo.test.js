const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

process.env.DEEPSEEK_API_KEY ||= 'test'
const { searchPhotos, getPhoto, PhotoError } = require('../photo.service')
const { withSlides, withTweetSlides } = require('../deepseek.service')

const hit = (id, extra) => ({ id, webformatURL: `https://pixabay.com/get/${id}_640.jpg`, largeImageURL: `https://pixabay.com/get/${id}_1280.jpg`, tags: 'cake', user: 'ada', pageURL: 'https://pixabay.com/photos/1/', ...extra })
let calls
const answer = (fn) => { axios.get = async (url, opts) => { calls.push({ url, opts }); return fn(url, opts) } }

beforeEach(() => { calls = []; process.env.PIXABAY_API_KEY = 'secret-key' })

test('a search is answered from memory the second time', async () => {
  answer(() => ({ data: { totalHits: 30, hits: [hit(1)] } }))
  const first = await searchPhotos(' Birthday Cake ')
  assert.deepEqual(await searchPhotos('birthday cake'), first)
  assert.equal(calls.length, 1)
  assert.equal(first.hasMore, true)
  assert.equal(calls[0].opts.params.safesearch, true)
  assert.equal(JSON.stringify(first).includes('secret-key'), false)
})

test('a missing key and a busy service give clear messages', async () => {
  delete process.env.PIXABAY_API_KEY
  await assert.rejects(searchPhotos('no key'), (e) => e instanceof PhotoError && e.status === 503)
  process.env.PIXABAY_API_KEY = 'secret-key'
  answer(() => { throw Object.assign(new Error('key=secret-key'), { response: { status: 429 } }) })
  await assert.rejects(searchPhotos('busy'), (e) => e.status === 429 && !e.message.includes('secret-key'))
})

test('only pictures from Pixabay itself are downloaded', async () => {
  await assert.rejects(getPhoto('../../etc'), { status: 404 })
  for (const largeImageURL of ['https://evilpixabay.com/a.jpg', 'http://169.254.169.254/x', 'https://pixabay.com.evil.com/a.jpg']) {
    answer(() => ({ data: { hits: [hit(7, { largeImageURL })] } }))
    await assert.rejects(getPhoto('7'), { status: 404 })
    assert.equal(calls.length, 1)
    calls = []
  }
  answer((url) => (url.endsWith('/api/') ? { data: { hits: [hit(8)] } } : { headers: { 'content-type': 'text/html' }, data: Buffer.from('no') }))
  await assert.rejects(getPhoto('8'), { status: 502 })
  answer((url) => (url.endsWith('/api/') ? { data: { hits: [hit(9)] } } : { headers: { 'content-type': 'image/jpeg' }, data: Buffer.from('jpg') }))
  assert.deepEqual(await getPhoto('9'), { name: 'photo-9.jpg', dataUrl: `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}` })
})

test('slides without a headline are dropped and the rest are capped at ten', () => {
  const [a, b] = withSlides([{ slides: [{ headline: ' One ', text: null }, { text: 'no headline' }, null, ...Array(12).fill({ headline: 'x', text: 'y' })] }, { slides: 'oops' }])
  assert.equal(a.slides.length, 10)
  assert.deepEqual(a.slides[0], { headline: 'One', text: '' })
  assert.deepEqual(b.slides, [])
})

test('a picture stays with its own tweet when the model skips one', () => {
  const [post] = withTweetSlides([{ threadParts: ['b', 'c', 'd'], slides: [{ tweet: 2, headline: 'B' }, { tweet: '4', headline: 'D', text: 'd' }] }])
  assert.deepEqual(post.slides.map(({ headline, text }) => ({ headline, text })), [{ headline: 'B', text: '' }, { headline: '', text: '' }, { headline: 'D', text: 'd' }])
  assert.deepEqual(post.slides.map((s) => s.design.layout), ['point', 'point', 'closing'])
})

test('a stray comma does not lose the whole answer', () => {
  const { extractJson } = require('../../utils/helpers')
  assert.deepEqual(extractJson('```json\n[{"a": ["x, ]", "say \\"hi\\",}",], },]\n```'), [{ a: ['x, ]', 'say "hi",}'] }])
  assert.equal(extractJson('{"a": '), null)
})
