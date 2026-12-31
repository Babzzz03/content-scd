const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const axios = require('axios')

process.env.DEEPSEEK_API_KEY ||= 'test'
const { searchPhotos, getPhoto, removeBackground, PhotoError } = require('../photo.service')
const { cloudinary } = require('../../middleware/upload.middleware')
const { withSlides, withTweetSlides } = require('../deepseek.service')

const hit = (id, extra) => ({ id, webformatURL: `https://pixabay.com/get/${id}_640.jpg`, largeImageURL: `https://pixabay.com/get/${id}_1280.jpg`, tags: 'cake', user: 'ada', pageURL: 'https://pixabay.com/photos/1/', ...extra })
let calls
const answer = (fn) => { axios.get = async (url, opts) => { calls.push({ url, opts }); return fn(url, opts) } }

beforeEach(() => { calls = []; process.env.PIXABAY_API_KEY = 'secret-key' })

test('a search is answered from memory the second time', async () => {
  answer(() => ({ data: { totalHits: 30, hits: Array.from({ length: 30 }, (_, i) => hit(i + 101)) } }))
  const first = await searchPhotos(' Birthday Cake ')
  assert.deepEqual(await searchPhotos('birthday cake'), first)
  assert.equal(calls.length, 1)
  assert.equal(first.hasMore, true)
  assert.equal(calls[0].opts.params.safesearch, true)
  assert.equal(JSON.stringify(first).includes('secret-key'), false)
})

test('pictures that match more of the words come first', async () => {
  answer(() => ({ data: { totalHits: 4, hits: [hit(1, { tags: 'river, bank' }), hit(2, { tags: 'woman, park' }), hit(3, { tags: 'laptop, desk' }), hit(4, { tags: 'women, laptops, smiles' })] } }))
  assert.deepEqual((await searchPhotos('woman laptop smiling')).photos.map((p) => p.id), [4, 2, 3, 1])
})

test('what a picture is of counts for more than what else is in it', async () => {
  answer(() => ({ data: { totalHits: 3, hits: [
    hit(21, { tags: 'parsley, herb, green, fresh, leaf, cooking, glass, water, kitchen' }),
    hit(22, { tags: 'glass, water, kitchen, table' }),
    hit(23, { tags: 'cat, garden, tree' }),
  ] } }))
  const { photos } = await searchPhotos('glass water kitchen')
  assert.deepEqual(photos.map((p) => [p.id, p.isGoodMatch]), [[22, true], [21, false], [23, false]])
})

test('asking for a person never puts an animal or an odd picture first', async () => {
  answer(() => ({ data: { totalHits: 4, hits: [hit(11, { tags: 'elephant, african, outdoor, animal' }), hit(12, { tags: 'man, phone, railway, surreal' }), hit(13, { tags: 'man, phone, street' }), hit(14, { tags: 'boy, park' })] } }))
  assert.deepEqual((await searchPhotos('african man phone outdoor')).photos.map((p) => p.id), [13, 12, 14, 11])
})

test('a search that finds nothing is tried again without its last word', async () => {
  answer((url, { params }) => ({ data: params.q === 'cake lekki' ? { totalHits: 0, hits: [] } : { totalHits: 1, hits: [hit(5)] } }))
  assert.deepEqual((await searchPhotos('cake lekki')).photos.map((p) => p.id), [5])
})

test('every page of a big search shows different pictures', async () => {
  answer((url, { params }) => ({ data: { totalHits: 100, hits: Array.from({ length: params.page === 1 ? 72 : 28 }, (_, i) => hit(params.page * 1000 + i)) } }))
  const pages = await Promise.all([1, 2, 3, 4, 5].map((n) => searchPhotos('party hats', n)))
  assert.deepEqual(pages.map((p) => p.photos.length), [24, 24, 24, 24, 4])
  assert.deepEqual(pages.map((p) => p.hasMore), [true, true, true, true, false])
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

// ─── Background removal ───────────────────────────────────────────────────────

const PHOTO = 'data:image/png;base64,iVBORw0KGgo='
let deleted
const storage = () => {
  deleted = []
  cloudinary.config({ cloud_name: 'test', api_key: 'k', api_secret: 's' })
  cloudinary.uploader.upload = async () => ({ public_id: 'postflow/cutouts/1', version: 1 })
  cloudinary.uploader.destroy = async (id) => { deleted.push(id) }
}

test('a cutout is waited for, returned, and our copy is deleted', async () => {
  storage()
  answer(() => (calls.length < 3 ? { status: 423, headers: {} } : { status: 200, headers: {}, data: Buffer.from('cut') }))
  const { dataUrl } = await removeBackground(PHOTO, { pollMs: 1 })
  assert.equal(dataUrl, `data:image/webp;base64,${Buffer.from('cut').toString('base64')}`)
  assert.equal(calls.length, 3)
  assert.deepEqual(deleted, ['postflow/cutouts/1'])
})

test('a failed or endless cutout gives a clear message and still deletes our copy', async () => {
  for (const [status, message] of [[423, /too long/], [400, /could not be removed/]]) {
    storage()
    answer(() => ({ status, headers: {} }))
    await assert.rejects(removeBackground(PHOTO, { waitMs: 5, pollMs: 1 }), (e) => e instanceof PhotoError && message.test(e.message))
    assert.equal(deleted.length, 1)
  }
})

test('only a real picture is sent for background removal', async () => {
  storage()
  for (const bad of [undefined, {}, 'https://169.254.169.254/x.png', 'data:text/html;base64,PGI+', 'data:image/svg+xml;base64,PHN2Zz4=']) {
    await assert.rejects(removeBackground(bad), { status: 400 })
  }
  assert.equal(calls.length, 0)
})
