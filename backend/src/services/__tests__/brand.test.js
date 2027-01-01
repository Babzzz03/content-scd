const test = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'test'

const { asList } = require('../../utils/helpers')
const { ANGLES, pickAngles, attachStrategies } = require('../marketingAngles')
const { buildVoiceContext, normalizeBrandProfile, safeFlyerTag, tweetLength, hideLinks } = require('../deepseek.service')
const { parseWebsiteUrl, extractPage, findKeyPages, isPublicIp } = require('../brandWebsite.service')

// ─── AI output shapes ─────────────────────────────────────────────────────────

test('asList accepts a list, a bare object and a wrapped list', () => {
  assert.deepEqual(asList([{ a: 1 }]), [{ a: 1 }])
  assert.deepEqual(asList({ caption: 'x', hashtags: ['a'] }), [{ caption: 'x', hashtags: ['a'] }])
  assert.deepEqual(asList({ posts: [{ a: 1 }, { a: 2 }] }), [{ a: 1 }, { a: 2 }])
})

test('asList keeps a single carousel whole, and does not take its slides for posts', () => {
  const carousel = { caption: 'x', flyerTag: 'Tips', hashtags: ['a'], slides: [{ layout: 'cover' }, { layout: 'cta' }] }
  assert.deepEqual(asList(carousel), [carousel])
  assert.deepEqual(asList({ posts: [carousel], count: 1 }), [carousel])
})

test('the AI never sees a link, and every one comes back as it was', () => {
  const text = 'Look: https://github.com/a/b-c (Parts).\nhttps://x.ng/p?a=1&b=2, again https://github.com/a/b-c'
  const { hidden, showLinks } = hideLinks(text)
  assert.equal(hidden, 'Look: [link1] (Parts).\n[link2], again [link1]')
  assert.equal(showLinks(hidden), text)
  assert.equal(showLinks('New [Link2] and [link9]'), 'New https://x.ng/p?a=1&b=2 and ')
})

test('asList rejects unusable output', () => {
  for (const bad of [null, undefined, 'text', {}]) assert.equal(asList(bad), null)
})

test('tweet length counts emoji as two, as X does', () => {
  assert.equal(tweetLength('hello'), 5)
  assert.equal(tweetLength('₦500 🎂'), 8)
  assert.equal(tweetLength('See https://github.com/a/very-long-name-that-goes-on-and-on'), 27)
})

test('a picture label never calls a true claim a myth', () => {
  for (const bad of ['Myth', 'MYTH', 'Money myths', 'Common Myth ']) assert.equal(safeFlyerTag(bad), 'Myth busted')
  for (const fine of ['Myth busted', 'Myth or fact', 'Cake tips', '']) assert.equal(safeFlyerTag(fine), fine)
  assert.equal(safeFlyerTag(undefined), '')
})

// ─── Marketing angles ─────────────────────────────────────────────────────────

test('a batch never repeats a strategy until all are used', () => {
  assert.equal(new Set(pickAngles(3).map((a) => a.id)).size, 3)
  assert.equal(new Set(pickAngles(ANGLES.length).map((a) => a.id)).size, ANGLES.length)
  assert.equal(pickAngles(ANGLES.length + 2).length, ANGLES.length + 2)
})

test('three posts always serve three different goals', () => {
  for (let i = 0; i < 50; i++) assert.equal(new Set(pickAngles(3).map((a) => a.goal)).size, 3)
})

test('a chosen kind of post is used for every variation, an unknown one is ignored', () => {
  assert.deepEqual(pickAngles(3, 'myth-busting').map((a) => a.id), Array(3).fill('myth-busting'))
  assert.equal(new Set(pickAngles(3, 'nonsense').map((a) => a.id)).size, 3)
})

test('posts are labelled by id, or by position when the id is missing', () => {
  const [first, second] = ANGLES
  const posts = attachStrategies([{ content: 'a', strategyId: second.id }, { content: 'b' }], [first, second])
  assert.equal(posts[0].strategy.id, second.id)
  assert.equal(posts[1].strategy.id, second.id)
  assert.equal('strategyId' in posts[0], false)
})

// ─── Brand context ────────────────────────────────────────────────────────────

test('a saved brand voice reaches the prompt even when isGenerated is false', () => {
  const ctx = buildVoiceContext({ isGenerated: false, brandName: 'Ade Bakes', sampleContent: 'Bakes bread in Ikeja', targetAudience: 'Busy parents' })
  for (const part of ['Ade Bakes', 'Bakes bread in Ikeja', 'Busy parents']) assert.ok(ctx.includes(part))
})

test('user edits win over the AI profile, and a cleared field stays cleared', () => {
  const voiceProfile = { targetAudienceSummary: 'AI audience', styleNotes: 'AI style' }
  const ctx = buildVoiceContext({ targetAudience: 'My audience', styleNotes: '', voiceProfile })
  assert.ok(ctx.includes('My audience'))
  assert.ok(!ctx.includes('AI audience'))
  assert.ok(!ctx.includes('AI style'))
})

test('no brand voice adds nothing to the prompt', () => {
  assert.equal(buildVoiceContext(null), '')
  assert.equal(buildVoiceContext({}), '')
})

test('website profile is forced into the shape the form expects', () => {
  const p = normalizeBrandProfile({ brandName: ' Ade ', tone: ['Bold', 'spicy'], styleNotes: ['One.', 'Two.'], keyMessages: 'oops', inferred: ['tone', 'nonsense'] })
  assert.equal(p.brandName, 'Ade')
  assert.deepEqual(p.tone, ['bold'])
  assert.equal(p.styleNotes, 'One. Two.')
  assert.deepEqual(p.keyMessages, [])
  assert.deepEqual(p.inferred, ['tone'])
})

// ─── Website reader ───────────────────────────────────────────────────────────

test('private and reserved addresses are not public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::']) {
    assert.equal(isPublicIp(ip), false, ip)
  }
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) assert.equal(isPublicIp(ip), true, ip)
})

test('website addresses are tidied, and unsafe ones refused', () => {
  assert.equal(parseWebsiteUrl(' cakelagos.com ').href, 'https://cakelagos.com/')
  assert.equal(parseWebsiteUrl('https://user:pw@shop.ng/a#b').href, 'https://shop.ng/a')
  for (const bad of ['', 'not a site', 'http://localhost', 'http://127.0.0.1', 'http://2130706433', 'http://[::1]/', 'ftp://a.com', 'https://a.com:22']) {
    assert.throws(() => parseWebsiteUrl(bad), undefined, bad)
  }
})

test('extractPage keeps the words and drops the code', () => {
  const page = extractPage(`<head><title>Ade &amp; Co</title><meta name="description" content="Fresh bread"></head>
    <body><nav>Home Menu</nav><script>secret()</script><h1>Warm loaves</h1><p>Baked in Ikeja</p><p>Baked in Ikeja</p>
    <script type="application/ld+json">{"@type":"Bakery","name":"Ade Bakes"}</script></body>`)
  assert.equal(page.title, 'Ade & Co')
  assert.equal(page.description, 'Fresh bread')
  assert.equal(page.text, 'Warm loaves\nBaked in Ikeja')
  assert.ok(page.structured[0].includes('Ade Bakes'))
})

test('findKeyPages picks section pages on the same site only', () => {
  const html = '<a href="/about/team/jane">x</a><a href="/about">x</a><a href="https://other.com/services">x</a><a href="/services">x</a><a href="/menu.pdf">x</a>'
  assert.deepEqual(findKeyPages(html, new URL('https://www.shop.ng/')).map((u) => u.pathname), ['/about', '/services'])
})
