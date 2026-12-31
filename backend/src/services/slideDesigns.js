/**
 * Slide designs
 *
 * The AI chooses how each picture is laid out and writes content to fit it.
 * Its answer is checked here, because a comparison with one side or a big
 * number nobody can back up is worse than a plain slide.
 *
 * Keep the layout names in step with SLIDE_LAYOUTS in frontend/lib/slide-designs.ts
 */

// ─── What the AI is told ──────────────────────────────────────────────────────

const CAROUSEL_DESIGN_RULES = `
Each slide has a "layout". Choose the one that suits its content, and use at least two different middle layouts.
- "cover": only slide 1.
- "point": one idea. Add "number": 1, 2, 3... only when the slides are a numbered list such as tips, steps or mistakes.
- "stat": one short figure shown very large, in "stat", max 8 characters, e.g. "7" or "60 sec". ONLY a figure written in the topic or brand profile. Never invent one.
- "checklist": 3 to 5 "items", max 6 words each.
- "compare": two options side by side. "left" and "right" each have a "title" (max 3 words) and 2-3 "items" (max 5 words each).
- "myth": use it for at most two slides. "left" holds the myth and "right" the truth, each as one item of max 14 words.
- "closing": only the last slide. "button" is a 2-4 word invitation such as "Send us a message".
Give every "point" slide a "photo": 2-3 plain English words to find a stock photo of what THIS slide is about. Only people, things or places a camera can see, as plain nouns like woman laptop office, never the same as another slide's. It has to suit the business as well: a person at work rather than an object from a figure of speech, so no kitchen timer for a software company.
Leave out the fields a layout does not use.
`.trim()

/** Some kinds of post have a flyer of their own. The others keep the photo template. */
const DESIGN_FOR_STRATEGY = {
  'myth-busting': {
    layout: 'myth',
    shape: '{ "left": { "items": ["one myth as people say it, max 12 words"] }, "right": { "items": ["the truth, max 14 words"] } }',
  },
  faq: {
    layout: 'question',
    shape: '{ "left": { "items": ["one question, max 12 words"] }, "right": { "items": ["the answer, max 18 words"] } }',
  },
  checklist: { layout: 'checklist', shape: '{ "items": [3 to 5 steps, max 6 words each] }' },
  mistakes: { layout: 'mistakes', shape: '{ "items": [2 to 4 mistakes, max 6 words each] }' },
  comparison: {
    layout: 'compare',
    shape: '{ "left": { "title": "first option, max 3 words", "items": [2-3 points, max 5 words each] }, "right": { "title": "second option", "items": [...] } }',
  },
}

/**
 * Only the shapes this batch needs. Shown all of them, the model hands them out
 * in list order instead of matching each post to its own.
 */
const flyerDesignRule = (angles) => {
  const ids = [...new Set(angles.map((a) => a.id))]
  const shapes = ids.filter((id) => DESIGN_FOR_STRATEGY[id])
  if (!shapes.length) return 'null'
  if (ids.length === 1) return `${DESIGN_FOR_STRATEGY[ids[0]].shape}   // what the flyer shows. Required for every variation`
  return `...   // what the flyer shows. It depends on this post's strategyId:
${shapes.map((id) => `                               // "${id}": ${DESIGN_FOR_STRATEGY[id].shape}`).join('\n')}
                               // any other strategyId: null`
}

// Keep in step with FlyerMood in frontend/lib/types.ts, which picks a style from it
const FLYER_MOODS = ['bold', 'playful', 'elegant', 'clean', 'modern', 'serious']

const FLYER_MOOD_RULE = 'how the picture should feel. Go by what the BUSINESS sells first and the post second, so a bakery stays playful or elegant even in a list of tips. Vary it between variations when two fit. One of: "elegant" (beauty, weddings, fine food, fashion), "playful" (children, snacks, treats, fun), "modern" (apps, tech, online money), "clean" (health, learning, homes, services), "bold" (offers, events, sport), "serious" (warnings, law, safety)'

const cleanMood = (mood) => {
  const word = String(mood ?? '').trim().toLowerCase()
  return FLYER_MOODS.includes(word) ? word : ''
}

// ─── Checking the answer ──────────────────────────────────────────────────────

const text = (v, max) => (['string', 'number'].includes(typeof v) ? String(v).trim().slice(0, max) : '')
const items = (v, max = 5) => (Array.isArray(v) ? v : [v]).map((x) => text(x, 120)).filter(Boolean).slice(0, max)
// The model sometimes writes a side as plain text
const side = (v) => ({ title: text(v?.title, 40), items: items(typeof v === 'string' ? v : v?.items ?? v?.text, 3) })

const figures = (s) => (String(s).match(/\d[\d.,]*\d|\d/g) || []).map((n) => n.replace(/,/g, ''))

/** A figure printed this large must be one the business gave us. */
const isKnownFigure = (stat, source) => {
  const known = new Set(figures(source))
  const used = figures(stat)
  return used.length > 0 && used.every((n) => known.has(n))
}

/** @returns {object|null} a design that can be drawn, or null when parts are missing */
const cleanDesign = (layout, raw, source = '') => {
  const list = items(raw?.items)
  const [left, right] = [side(raw?.left), side(raw?.right)]
  switch (layout) {
    case 'point': {
      const number = Number(raw?.number)
      return { layout, ...(Number.isInteger(number) && number > 0 && number < 100 && { number }) }
    }
    case 'stat': {
      const stat = text(raw?.stat, 12)
      return isKnownFigure(stat, source) ? { layout, stat } : null
    }
    case 'checklist':
    case 'mistakes':
      return list.length > 1 ? { layout, items: list } : null
    case 'compare':
      return left.title && right.title && left.items.length && right.items.length ? { layout, left, right } : null
    case 'myth':
    case 'question':
      return left.items.length && right.items.length ? { layout, left, right } : null
    case 'closing':
      return { layout, button: text(raw?.button, 32) }
    default:
      return null
  }
}

/**
 * A myth without its truth would print the myth as a fact, so this returns null
 * instead of falling back to a plain slide. The headline and text fill any gap.
 */
const mythDesign = (slide) => {
  const [pairMyth, pairTruth] = items(slide.items)
  const myth = side(slide.left).items[0] || pairMyth || text(slide.headline, 120)
  const truth = side(slide.right).items[0] || pairTruth || text(slide.text, 120)
  return cleanDesign('myth', { left: { items: [myth] }, right: { items: [truth] } })
}

/** Words for a photo search. Anything longer finds nothing */
const photoWords = (slide) => text(slide?.photo, 60).split(/\s+/).slice(0, 4).join(' ')

/** The first slide keeps the photo template the user picked, and the last always closes. */
const designSlides = (slides, source) => {
  let dropped = 0
  const designed = slides.flatMap((slide, i) => {
    const { headline, text: body } = slide
    if (i === 0) return [{ headline, text: body }]
    const isLast = i === slides.length - 1
    if (!isLast && slide.layout === 'myth') {
      const design = mythDesign(slide)
      if (!design) dropped++
      return design ? [{ headline, text: body, design }] : []
    }
    const design = cleanDesign(isLast ? 'closing' : slide.layout, slide, source) || cleanDesign('point', slide)
    // Close the gap a dropped slide leaves in 1, 2, 3
    if (design.number > dropped) design.number -= dropped
    const photo = design.layout === 'point' ? photoWords(slide) : ''
    return [{ headline, text: body, design, ...(photo && { photo }) }]
  })
  // The model also numbers slides by position. A lone 03, or 03 then 05, looks
  // like a page went missing. A list may start at 2 when a checklist came first.
  const numbers = designed.map((s) => s.design?.number).filter(Boolean)
  const isList = numbers.length > 1 && numbers[0] <= 2 && numbers.every((n, i) => n === numbers[0] + i)
  if (!isList) designed.forEach((s) => { delete s.design?.number })
  return designed
}

/** One slide the user asked for later. It never takes the place of the cover or the closing. */
const addedSlide = (raw, source) => {
  const headline = text(raw?.headline, 120)
  if (!headline) return null
  const layout = ['point', 'stat', 'checklist', 'compare'].includes(raw.layout) ? raw.layout : 'point'
  const design = cleanDesign(layout, raw, source) || { layout: 'point' }
  // Its place in a numbered list is not known here
  delete design.number
  const photo = photoWords(raw)
  return { headline, text: text(raw.text, 240), design, ...(design.layout === 'point' && photo && { photo }) }
}

const flyerDesign = (strategyId, raw) => {
  const layout = DESIGN_FOR_STRATEGY[strategyId]?.layout
  // The model sometimes wraps its answer in the strategy's name
  return layout ? cleanDesign(layout, raw?.[strategyId] || raw) : null
}

module.exports = { FLYER_MOOD_RULE, cleanMood, CAROUSEL_DESIGN_RULES, flyerDesignRule, DESIGN_FOR_STRATEGY, cleanDesign, designSlides, addedSlide, flyerDesign }
