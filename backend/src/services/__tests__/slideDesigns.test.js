const test = require('node:test')
const assert = require('node:assert/strict')

const { cleanMood, cleanDesign, designSlides, addedSlide, flyerDesign, flyerDesignRule, DESIGN_FOR_STRATEGY } = require('../slideDesigns')
const { ANGLES } = require('../marketingAngles')

const two = (left, right) => ({ left, right })

test('a big figure is printed only when the business gave it', () => {
  const source = 'Settles in under 60 seconds. No ID up to $1,500. 7 networks.'
  assert.deepEqual(cleanDesign('stat', { stat: '60 sec' }, source), { layout: 'stat', stat: '60 sec' })
  assert.ok(cleanDesign('stat', { stat: '$1500' }, source))
  for (const stat of ['3%', '600', '6', 'Fast', '', null]) assert.equal(cleanDesign('stat', { stat }, source), null, String(stat))
})

test('a layout with missing parts is refused', () => {
  assert.equal(cleanDesign('checklist', { items: ['only one'] }), null)
  assert.equal(cleanDesign('compare', two({ title: 'A', items: ['x'] }, { title: 'B', items: [] })), null)
  assert.equal(cleanDesign('myth', two({ items: ['wrong'] }, null)), null)
  assert.equal(cleanDesign('spinning-cube', {}), null)
})

test('slides open with the photo cover, end with a closing, and never lose text', () => {
  const slides = [
    { layout: 'point', headline: 'Cover', text: 'a' },
    { layout: 'stat', headline: 'Made up', text: 'b', stat: '99%', number: 2 },
    { layout: 'checklist', headline: 'List', text: 'c', items: ['one', 'two'] },
    { layout: 'checklist', headline: 'End', text: 'd', button: 'Message us' },
  ]
  const out = designSlides(slides, 'no figures here')
  assert.equal(out[0].design, undefined)
  // A lone 2 is not a list, so the number goes
  assert.deepEqual(out[1].design, { layout: 'point' })
  assert.deepEqual(out[2].design.items, ['one', 'two'])
  assert.deepEqual(out[3].design, { layout: 'closing', button: 'Message us' })
  assert.deepEqual(out.map((s) => s.headline), ['Cover', 'Made up', 'List', 'End'])
  assert.deepEqual(designSlides([], ''), [])
})

test('each kind of post gets its own flyer, and the rest keep the photo', () => {
  assert.equal(flyerDesign('myth-busting', two({ items: ['m'] }, { items: ['f'] })).layout, 'myth')
  assert.equal(flyerDesign('checklist', { items: ['a', 'b'] }).layout, 'checklist')
  assert.equal(flyerDesign('checklist', { checklist: { items: ['a', 'b'] } }).layout, 'checklist')
  assert.equal(flyerDesign('checklist', null), null)
  assert.equal(flyerDesign('direct-offer', { items: ['a', 'b'] }), null)
  for (const id of Object.keys(DESIGN_FOR_STRATEGY)) assert.ok(ANGLES.some((a) => a.id === id), id)
})

test('the AI is shown only the shapes this batch needs', () => {
  const rule = flyerDesignRule([{ id: 'checklist' }, { id: 'direct-offer' }])
  assert.ok(rule.includes('"checklist"') && !rule.includes('"faq"'))
  assert.equal(flyerDesignRule([{ id: 'direct-offer' }]), 'null')
})

test('a myth is never printed without its truth', () => {
  const cover = { headline: 'Check first', text: '' }
  const end = { headline: 'Save this', text: '', layout: 'closing', button: 'Ask us' }
  const point = { headline: 'Buy well', text: 'x', layout: 'point', number: 4 }
  const run = (slide) => designSlides([cover, { headline: 'Natural means harmless', text: '', layout: 'myth', ...slide }, point, end], '')

  const lost = run({ left: { items: ['Natural means harmless'] } })
  assert.equal(lost.length, 3)
  assert.ok(!JSON.stringify(lost).includes('harmless'))

  for (const shape of [{ left: 'Natural means harmless', right: 'Natural can still interact' }, { items: ['Natural means harmless', 'Natural can still interact'] }, { text: 'Natural can still interact' }]) {
    const { design } = run(shape)[1]
    assert.deepEqual([design.left.items[0], design.right.items[0]], ['Natural means harmless', 'Natural can still interact'])
  }
})

test('numbers are kept for a list and removed when they only mark the page', () => {
  const numbers = (...list) => designSlides([{ headline: 'c' }, ...list.map((s) => ({ headline: 'h', text: 't', layout: 'point', ...s })), { headline: 'e' }], '').map((s) => s.design?.number).filter(Boolean)
  const lostMyth = { headline: 'm', text: '', layout: 'myth' }
  assert.deepEqual(numbers({ number: 1 }, { number: 2 }, { number: 3 }), [1, 2, 3])
  assert.deepEqual(numbers({ layout: 'checklist', items: ['a', 'b'] }, { number: 2 }, { number: 3 }), [2, 3])
  assert.deepEqual(numbers({ number: 1 }, lostMyth, { number: 3 }), [1, 2])
  assert.deepEqual(numbers({ number: 3 }, { number: 5 }), [])
  assert.deepEqual(numbers({ number: 3 }), [])
})

test('only moods the site can match are passed on', () => {
  assert.equal(cleanMood(' Elegant '), 'elegant')
  assert.equal(cleanMood('cozy'), '')
  assert.equal(cleanMood(undefined), '')
})

test('a slide about one thing brings words for its photo, others do not', () => {
  const out = designSlides([
    { layout: 'cover', headline: 'Cover', text: '' },
    { layout: 'point', headline: 'One', text: '', photo: 'baker kneading fresh dough by hand' },
    { layout: 'checklist', headline: 'List', text: '', items: ['a', 'b'], photo: 'oven' },
    { layout: 'closing', headline: 'End', text: '', photo: 'shop' },
  ], '')
  assert.deepEqual(out.map((s) => s.photo), [undefined, 'baker kneading fresh dough', undefined, undefined])
})

test('an added slide is never empty, a cover or a closing', () => {
  assert.equal(addedSlide({ layout: 'point', headline: ' ' }, ''), null)
  assert.equal(addedSlide(null, ''), null)
  assert.deepEqual(addedSlide({ layout: 'closing', headline: 'Hi', text: 'x', number: 3, photo: 'cake' }, ''), { headline: 'Hi', text: 'x', design: { layout: 'point' }, photo: 'cake' })
  // Half a comparison becomes a plain point, not a gap
  assert.equal(addedSlide({ layout: 'compare', headline: 'A or B', left: { title: 'A', items: ['x'] } }, '').design.layout, 'point')
})

test('ideas are a mix of kinds, unless one was asked for', () => {
  process.env.DEEPSEEK_API_KEY ||= 'test'
  const { planIdeaTypes } = require('../deepseek.service')
  for (const start of [0, 1, 2, 3, 4]) assert.ok(new Set(planIdeaTypes('instagram', 3, undefined, start)).size > 1, String(start))
  assert.deepEqual(planIdeaTypes('x', 3, 'thread'), ['thread', 'thread', 'thread'])
  // A kind the platform does not have is no reason to fail
  assert.equal(planIdeaTypes('x', 2, 'carousel', 0).length, 2)
})
