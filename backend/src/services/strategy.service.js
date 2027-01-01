/**
 * Marketing strategies, and the day by day plan made from one.
 *
 * strategyCalendar.js decides everything that has to be exact. The AI writes the
 * thinking around it, and what it writes is checked: weeks stay inside their
 * phase, tools come from a list we know, and a number nobody gave it is sent back
 * once and then cut out.
 */
const logger = require('../utils/logger')
const Strategy = require('../models/Strategy')
const BrandVoice = require('../models/BrandVoice')
const Post = require('../models/Post')
const { chat, cleanTextFields, buildVoiceContext, HONESTY_RULES } = require('./deepseek.service')
const { ANGLES } = require('./marketingAngles')
const { extractJson, asList, clamp } = require('../utils/helpers')
const calendarOf = require('./strategyCalendar')

const { PLATFORM_LABELS, WEEKS, WORKLOADS, sayDay, addDays, weekStart } = calendarOf

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

// ─── What the owner asks for ──────────────────────────────────────────────────

const GOALS = {
  'grow-followers': 'grow followers',
  'increase-engagement': 'get more likes, comments and saves',
  'drive-traffic': 'bring people to the website',
  'product-launch': 'launch a product',
  'brand-awareness': 'become known',
  'lead-generation': 'get enquiries from possible customers',
}
const STAGES = {
  startup: 'just starting, with few or no customers yet',
  growing: 'has some customers and is growing',
  established: 'established, with steady customers',
  scaling: 'expanding quickly',
}
const BUDGETS = {
  bootstrap: 'no money for marketing. Free things only, no adverts, no paid partners',
  low: 'up to $100 a month',
  medium: '$100 to $500 a month',
  enterprise: 'more than $500 a month',
}

const known = (list, allowed) => [...new Set(Array.isArray(list) ? list : [])].filter((item) => Object.hasOwn(allowed, item))

/** Only what we know, in the shape we expect. Throws when something needed is missing. */
const readInput = (body, today = new Date().toISOString().slice(0, 10)) => {
  const goals = known(body.goals, GOALS)
  const platforms = known(body.platforms, PLATFORM_LABELS)
  if (!goals.length || !platforms.length) throw fail('Choose at least one goal and one platform.', 400)

  const pick = (value, allowed, usual) => (typeof value === 'string' && Object.hasOwn(allowed, value) ? value : usual)
  const { startDate, launchDate } = body
  // A day of slack, because their day can be behind ours
  if (!calendarOf.isDay(startDate) || calendarOf.daysBetween(today, startDate) < -1 || calendarOf.daysBetween(today, startDate) > 366) {
    throw fail('Choose a start day from today on.', 400)
  }
  const timeline = pick(body.timeline, WEEKS, '3-months')
  const isLaunch = goals.includes('product-launch') && Boolean(launchDate)
  if (isLaunch && (!calendarOf.isDay(launchDate) || !calendarOf.weekOf(startDate, launchDate, WEEKS[timeline]))) {
    throw fail('The launch day has to fall inside the plan. Choose another day or a longer plan.', 400)
  }

  const followers = {}
  for (const platform of platforms) {
    const count = body.followers?.[platform]
    if (Number.isInteger(count) && count >= 0 && count < 1e9) followers[platform] = count
  }
  return {
    goals, platforms, startDate, timeline, followers,
    launchDate: isLaunch ? launchDate : null,
    workload: pick(body.workload, WORKLOADS, 'steady'),
    budget: pick(body.budget, BUDGETS, 'bootstrap'),
    businessStage: pick(body.businessStage, STAGES, 'growing'),
    useBrandVoice: body.useBrandVoice !== false,
    request: String(body.request ?? '').trim().slice(0, 2000),
  }
}

// ─── Tools ────────────────────────────────────────────────────────────────────

// The AI chooses from these. Left to itself it advised other schedulers, and prices it remembered
const TOOLS = {
  'google-analytics': { name: 'Google Analytics', category: 'Website visits', pricing: 'Free' },
  'search-console': { name: 'Google Search Console', category: 'Being found on Google', pricing: 'Free' },
  'google-business': { name: 'Google Business Profile', category: 'Being found on Google Maps', pricing: 'Free' },
  'google-trends': { name: 'Google Trends', category: 'What people search for', pricing: 'Free' },
  'google-forms': { name: 'Google Forms', category: 'Asking customers', pricing: 'Free' },
  'whatsapp-business': { name: 'WhatsApp Business app', category: 'Talking to customers', pricing: 'Free' },
  'instagram-insights': { name: 'Instagram Insights', category: 'Your numbers', pricing: 'Free with a professional account', platform: 'instagram' },
  capcut: { name: 'CapCut', category: 'Editing videos', pricing: 'Free version available' },
  'obs-studio': { name: 'OBS Studio', category: 'Recording your screen', pricing: 'Free' },
  'meta-ads': { name: 'Meta Ads Manager', category: 'Adverts', pricing: 'You pay for the adverts', platform: 'instagram', isPaid: true },
}
const toolsFor = ({ budget, platforms }) =>
  Object.entries(TOOLS).filter(([, t]) => !(t.isPaid && budget === 'bootstrap') && (!t.platform || platforms.includes(t.platform)))

const POSTFLOW = `
The owner works in PostFlow. It already does these, so use them by these names and never advise another app for them:
- writes posts, threads and carousels with AI and designs the pictures, and schedules them ("Create Post")
- post ideas ("Post Ideas") and video ideas ("Content Ideas")
- finds posts to comment on and writes the comment ("Comment on other people's posts", for X and Instagram)
- suggests answers to comments under their own Instagram posts
- finds local businesses with phone numbers ("Google Leads")
It does not film or edit video, run adverts, send email or build websites.
`.trim()

// ─── Checking what was written ────────────────────────────────────────────────

const OTHER_SCHEDULERS = /\b(buffer|hootsuite|sprout social|socialbee|publer|metricool|tailwind app|sendible|agorapulse|postiz|typefully|hypefury|taplio|planoly|loomly|contentstudio|coschedule)\b/i
const ONE = '(?:\\d[\\d,.]*|one|two|three|four|five|six|seven|eight|nine|ten)'
// Money, percentages, "3x faster" and "500 clicks": nobody knows these unless the owner said them
const FIGURES = /[$₦€£]\s?\d[\d,.]*\s?[kmb]?\b|\b\d[\d,.]*\s?(?:%|percent\b)|\b\d[\d,.]*x\b|\b\d[\d,.]*k?\+?\s(?:new\s)?(?:followers?|clicks?|customers?|clients?|users?|sales?|views?|impressions|sign-?ups?|leads?|visits?|visitors?|downloads?)\b/gi
// We count the posts. A second number beside ours only confuses
const POSTING_PACE = new RegExp(`\\b${ONE}(?:\\s?x|\\stimes|\\s(?:to|or)\\s${ONE})?\\s?(?:new\\s)?(?:posts?\\s)?(?:a|per|each|every)\\s(?:week|day|month)\\b`, 'i')

// "The question we get most" and "I built this because": the AI has never met a customer or the owner
const MADE_UP_EXPERIENCE = /\b(?:most|many|some|all|every|a lot) (?:of )?(?:our )?(?:\w+ )?(?:ask|tell|asked|told) (?:us|me)\b|\b(?:people|customers|clients|couples|users) (?:often |always |keep )?(?:ask|asking|tell|telling) (?:us|me)\b|\b(?:questions?|thing|one) (?:we|I) (?:get|hear|am asked|are asked)\b|\b(?:we|I) (?:often |always )?(?:get asked|hear (?:this|that|it))\b|\basked us (?:most|every|last|this)\b|\bI (?:built|founded|started|created|got tired|used to|remember|learned|learnt|noticed)\b/i

/** Sentence by sentence, or words from two of them make a problem that is not there. */
const problemIn = (text, facts) => sentencesOf(text).map((s) => problemInSentence(s, facts)).find(Boolean) ?? ''
const sentencesOf = (text) => text.split(/(?<=[.!?])\s+/)

/** What is wrong with it, or ''. */
const problemInSentence = (text, facts) => {
  if (MADE_UP_EXPERIENCE.test(text)) return 'tells something a customer or the owner said or lived, which nobody told you'
  if (OTHER_SCHEDULERS.test(text)) return 'names an app that PostFlow replaces'
  if (/\bposts?\b|\bposting\b/i.test(text) && POSTING_PACE.test(text)) return 'says how often to post, which is already decided'
  const figure = [...text.matchAll(FIGURES)].find((match) => {
    const digits = match[0].match(/\d[\d,.]*/)[0].replace(/[,.]+$/, '').replace(/,/g, '')
    // "Write to 5 customers" is work to do. "Get 5 customers" is a promise
    const isWork = /\d\s[a-z-]+$/i.test(match[0]) && !/percent/i.test(match[0]) && Number(digits) >= 2 && Number(digits) <= 30
      && !/\b(?:get|gain|win|reach|attract|earn|bring|expect|grow)\b[^.]{0,30}$/i.test(text.slice(0, match.index))
    return !isWork && !facts.has(digits)
  })
  return figure ? `"${figure[0].trim()}" is a number nobody gave you` : ''
}

/** Every number the owner or the brand profile gave, which the AI may repeat. */
const factsIn = (...texts) => new Set((texts.join(' ').match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[,.]+$/, '').replace(/,/g, '')))

const text = (value, limit = 600) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, limit) : '')
const texts = (list, count, limit) => (Array.isArray(list) ? list : []).map((item) => text(item, limit)).filter(Boolean).slice(0, count)
const objects = (list) => (Array.isArray(list) ? list : []).filter((item) => item && typeof item === 'object' && !Array.isArray(item))
/** What to have ready. The model writes "empty" or "none" when there is nothing. */
const needsOf = (value) => text(value, 200).replace(/^(?:empty|none|nothing|n\/a|no needs?)\.?$/i, '')
/** The list in an answer. Sometimes it comes wrapped, as { "weeks": [...] }. */
const listIn = (raw) => objects(asList(cleanTextFields(extractJson(raw || ''))))
const level = (value) => (['low', 'medium', 'high'].includes(value) ? value : 'medium')

const allText = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(allText) : [])
const problemsOf = (value, facts) => [...new Set(allText(value).map((t) => [t, problemIn(t, facts)]).filter(([, p]) => p).map(([t, p]) => `"${t.slice(0, 140)}": ${p}`))]

/** Cuts out the sentences that still have a problem. */
const keepSound = (value, facts) => {
  if (typeof value === 'string') {
    return problemIn(value, facts) ? sentencesOf(value).filter((s) => !problemInSentence(s, facts)).join(' ') : value
  }
  // An emptied step or title disappears with its place in the list
  if (Array.isArray(value)) return value.map((v) => keepSound(v, facts)).filter((v) => v !== '')
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, keepSound(v, facts)]))
  return value
}

// ─── The strategy ─────────────────────────────────────────────────────────────

const POST_TYPES = { x: ['single', 'thread'], linkedin: ['text', 'image', 'carousel'], instagram: ['carousel', 'single', 'story'] }
const postTypeFor = (platform, postType) => (POST_TYPES[platform].includes(postType) ? postType : POST_TYPES[platform][0])
const kindOf = (id) => (ANGLES.some((a) => a.id === id) ? id : 'educate')
const describeTypes = (platforms) => platforms.map((p) => `${p}: ${POST_TYPES[p].join(', ')}`).join(' | ')
const describeKinds = () => ANGLES.map((a) => `${a.id} (${a.label})`).join(', ')

const STRATEGIST = `
You advise small businesses on social media. The owner does the work alone, without a marketing background, and follows your words to the letter.
- Be concrete. Say what to do, where, with what, and how they know it is finished. "Engage with your audience" and "post valuable content" help nobody.
- Everything must fit THIS business: its products, its customers, the questions those customers ask. If a sentence would fit any other business, rewrite it.
- Say why, in terms of how their customers think or how the platform works. Never with a statistic.
- Be honest about what is hard, and order things by what matters most.
- Write in plain short sentences. Explain or avoid words such as "KPI", "funnel", "UGC", "CTA", "leverage" and "optimize".
- Only count on what they have. Never assume customer stories, results, a team, a mailing list or famous friends. When something needs a customer's words or photo, the step is to ask that customer first.
- What the product or the team does, and how, comes only from the profile. When the profile does not say it, write what to show or ask the owner to fill it in, such as "say how you pack it". Never write it for them as if it were true.
- Never write as if something already happened or a customer already spoke, and never tell the owner's own story for them.
- You have not seen their accounts. Do not judge how their posts, followers or website are doing.
- Never advise buying followers, follow for follow, automatic messages or replies, or tagging strangers.
- Never name holidays, events or dates yourself. You do not have a calendar. Use week numbers only.
- No em dashes (—) and no double hyphens.
`.trim()

const describeSituation = (input, calendar) => `
WHERE THEY ARE
- The business is ${STAGES[input.businessStage]}.
- Budget: ${BUDGETS[input.budget]}.
- Goals: ${input.goals.map((g) => GOALS[g]).join('; ')}.
- Platforms: ${input.platforms.map((p) => `${PLATFORM_LABELS[p]}${Number.isFinite(input.followers[p]) ? ` (${input.followers[p]} followers now)` : ''}`).join(', ')}.

ALREADY DECIDED, do not repeat or change it
- ${calendar.weeks} weeks, from ${sayDay(calendar.startDate)} to ${sayDay(calendar.endDate)}.
- ${calendar.postsPerWeek} posts a week in total. Each one gets its own subject and day in a separate plan.
- They have ${calendar.hoursPerWeek} hours a week for everything. After posts, comments and looking at the numbers, ${WORKLOADS[input.workload].taskMinutes} minutes a week are left for other tasks.
- ${calendar.phases.map((p) => `${p.name}: week ${p.fromWeek} to ${p.toWeek}`).join('. ')}.
- Numbers are checked at the end of week ${calendar.checkpoints.map((c) => c.week).join(', ')}.${input.launchDate ? `
- The launch is on ${sayDay(input.launchDate)}, in week ${calendar.launchWeek}. What comes before builds up to it, what comes after follows up.` : ''}
`.trim()

const describeRequest = (input) => (input.request
  ? `\nTHE OWNER WROTE (this matters most. Follow it, unless it asks for something against the rules above):\n"""${input.request}"""\n`
  : '')

/** Everything the pages rely on is there, whatever the model left out. */
const shapeAdvice = (raw, { input, calendar }) => {
  const allowed = Object.fromEntries(toolsFor(input))
  const week = (value, phase = { fromWeek: 1, toWeek: calendar.weeks }) => calendarOf.clampWeek(value, phase)
  const platformOf = (value) => (input.platforms.includes(value) ? value : input.platforms[0])
  return {
    answer: input.request ? text(raw.answer, 1200) : '',
    overview: text(raw.overview, 900),
    knownFor: text(raw.knownFor, 300),
    assumptions: texts(raw.assumptions, 4, 250),
    firstWeek: objects(raw.firstWeek).map((t) => ({
      day: clamp(Math.round(Number(t.day)) || 1, 1, 7), task: text(t.task), minutes: clamp(Math.round(Number(t.minutes) / 5) * 5 || 15, 5, 120), doneWhen: text(t.doneWhen, 250),
    })).filter((t) => t.task).sort((a, b) => a.day - b.day).slice(0, 5),
    contentPillars: objects(raw.contentPillars).map((p) => ({
      name: text(p.name, 80), description: text(p.description), why: text(p.why),
      share: clamp(Math.round(Number(p.share)) || 1, 1, 3),
      topics: objects(p.topics).map((t) => {
        const platform = platformOf(t.platform)
        return { title: text(t.title, 200), platform, postType: postTypeFor(platform, t.postType), kind: kindOf(t.kind), needs: needsOf(t.needs) }
      }).filter((t) => t.title).slice(0, 4),
    })).filter((p) => p.name && p.topics.length).slice(0, 5),
    growthTactics: objects(raw.growthTactics).map((t) => ({
      title: text(t.title, 120), why: text(t.why), steps: texts(t.steps, 6, 400), doneWhen: text(t.doneWhen, 250),
      platform: input.platforms.includes(t.platform) ? t.platform : null,
      week: week(t.week), effort: level(t.effort), impact: level(t.impact),
    })).filter((t) => t.title && t.steps.length >= 2).sort((a, b) => a.week - b.week).slice(0, 5),
    phases: calendar.phases.map((phase, i) => {
      const own = objects(raw.phases)[i] ?? {}
      return {
        focus: text(own.focus, 250), doneWhen: text(own.doneWhen, 300),
        milestones: objects(own.milestones).map((m) => ({ week: week(m.week, phase), action: text(m.action, 400), doneWhen: text(m.doneWhen, 250) }))
          .filter((m) => m.action).sort((a, b) => a.week - b.week).slice(0, 6),
      }
    }),
    tools: objects(raw.tools).filter((t, i, all) => Object.hasOwn(allowed, t.id) && all.findIndex((o) => o.id === t.id) === i)
      .map((t) => ({ ...allowed[t.id], use: text(t.use, 400) })).filter((t) => t.use).slice(0, 4),
  }
}

/** What makes it too thin to follow. */
const gapsIn = (advice, input) => [
  !advice.overview && 'overview is empty',
  input.request && !advice.answer && 'answer is empty, and the owner asked for something',
  advice.firstWeek.length < 3 && 'firstWeek needs at least 3 tasks',
  advice.contentPillars.length < 3 && 'contentPillars needs at least 3, each with 3 topics',
  advice.growthTactics.length < 3 && 'growthTactics needs at least 3, each with steps',
  advice.phases.some((p) => !p.focus || p.milestones.length < 2) && 'each of the 3 phases needs a focus and at least 2 milestones',
].filter(Boolean)

// There is nothing to look back on yet, and few comments to answer, so that time goes to setting up
const firstWeekMinutes = ({ workload }) => {
  const { taskMinutes, reviewMinutes, replyDays, replyMinutes } = WORKLOADS[workload]
  return Math.min(taskMinutes + reviewMinutes + (replyDays * replyMinutes) / 2, 120)
}

/** Keeps the first tasks that fit in the time. The promise is hours a week, so it has to be true. */
const fitInto = (tasks, minutes) => {
  let used = 0
  return tasks.filter((t, i) => (i === 0 || used + t.minutes <= minutes + 5) && (used += t.minutes, true))
}

const writeAdvice = async ({ input, calendar, brandVoice, recentPosts }) => {
  const brand = input.useBrandVoice ? buildVoiceContext(brandVoice) : ''
  const facts = factsIn(brand, input.request, ...Object.values(input.followers), calendar.weeks)
  const systemPrompt = [STRATEGIST, HONESTY_RULES, POSTFLOW, brand, 'Return ONLY valid JSON.'].filter(Boolean).join('\n\n')
  const userPrompt = `
Write the strategy for ${brandVoice?.brandName && input.useBrandVoice ? brandVoice.brandName : 'this business'}.

${describeSituation(input, calendar)}
${describeRequest(input)}${recentPosts.length ? `\nPOSTED LATELY, so build on it and do not repeat it:\n${recentPosts.map((p) => `- ${p}`).join('\n')}\n` : ''}
Return JSON:
{
  "answer": "${input.request ? 'a direct answer to what the owner wrote, 2 to 5 sentences. If what they want is not realistic in this time or with this budget, say so kindly and say what is' : ''}",
  "overview": "3 sentences: the one idea behind this strategy, why it fits these customers, and what to do first",
  "knownFor": "one sentence: what people should remember this business for",
  "assumptions": ["2 to 4 things you had to assume, which the owner should correct if wrong"],
  "firstWeek": [{ "day": 1, "task": "one thing to do, with exactly how", "minutes": 20, "doneWhen": "..." }],
  "contentPillars": [{
    "name": "...", "description": "what it covers and how to make one, 2 sentences", "why": "why these customers care",
    "share": 2,
    "topics": [{ "title": "a finished subject for one post, specific enough to start writing", "platform": "...", "postType": "...", "kind": "...", "needs": "what to have ready, such as a screen recording of ..., or empty" }]
  }],
  "growthTactics": [{
    "title": "...", "platform": "one of theirs, or empty", "why": "...",
    "steps": ["3 to 5 steps in order. Each one says exactly what to do, with the words to use where that helps"],
    "week": 2, "doneWhen": "...", "effort": "low|medium|high", "impact": "low|medium|high"
  }],
  "phases": [{ "focus": "...", "milestones": [{ "week": 1, "action": "...", "doneWhen": "..." }], "doneWhen": "how they know they are ready to move on" }],
  "tools": [{ "id": "...", "use": "what this business uses it for, and the first thing to do in it" }]
}

- firstWeek: ${input.workload === 'light' ? 3 : 4} tasks on different days, together at most ${firstWeekMinutes(input)} minutes. Profile first, then what has to be ready before the first posts, such as photos or recordings. The posts themselves are planned separately, so never list making or scheduling one.
- phases, milestones and tactics are about everything except single posts: preparing, asking, talking to people, offers, partners, the website, following up. Never "post a carousel about ...".
- contentPillars: 4. "share" is its weight from 1 to 3. Each has 3 topics. None may be about the business talking about itself.
- "platform" is one of: ${input.platforms.join(', ')}. "postType" by platform: ${describeTypes(input.platforms)}. "kind" is one of: ${describeKinds()}.
- growthTactics: 4, other than posting. Cheapest and surest first. "week" is when to start, from 1 to ${calendar.weeks}, no two in the same week.
- phases: exactly 3, in order, with 3 to 4 milestones each. Weeks inside ${calendar.phases.map((p) => `${p.fromWeek} to ${p.toWeek}`).join(', ')}.
- tools: only the ones that really help here, 2 to 4, by id: ${toolsFor(input).map(([id, t]) => `${id} (${t.name}, ${t.category})`).join(', ')}.
- Never say how often to post and never name a target number. Both are decided already.
`.trim()

  const ask = async (extra = '') => {
    const parsed = extractJson(await chat(systemPrompt, userPrompt + extra, { temperature: 0.7, maxTokens: 7000, timeoutMs: 120000 }))
    return shapeAdvice(cleanTextFields(parsed && !Array.isArray(parsed) ? parsed : {}), { input, calendar })
  }
  const faults = (advice) => [...gapsIn(advice, input), ...problemsOf(advice, facts)]

  let advice = await ask()
  const first = faults(advice)
  if (first.length) {
    logger.info(`[STRATEGY] Asking again: ${first.join(' | ')}`)
    const second = await ask(`\n\nYour last answer had these problems. Write it again without them:\n${first.map((f) => `- ${f}`).join('\n')}`)
      .catch((err) => { logger.warn('[STRATEGY] The second try failed', { message: err.message }); return null })
    // Complete comes before tidy, because what is untidy can be cut
    const weigh = (a) => gapsIn(a, input).length * 100 + problemsOf(a, facts).length
    if (second && weigh(second) <= weigh(advice)) advice = second
  }
  // Shaped again, so a tactic that lost its steps goes as a whole
  advice = reshape(keepSound(advice, facts), { input, calendar })
  if (!advice.overview || advice.contentPillars.length < 2) throw fail('The AI could not finish the strategy. Please try again.', 502)
  advice.firstWeek = fitInto(advice.firstWeek, firstWeekMinutes(input))
  return advice
}

/** Once more through the same door, for advice that had sentences cut out. */
const reshape = (advice, about) => ({ ...shapeAdvice(advice, about), tools: advice.tools.filter((t) => t.use) })

// ─── The day by day plan ──────────────────────────────────────────────────────

const slotsOf = ({ input, calendar, advice }) =>
  calendarOf.spreadPillars(calendarOf.planSlots({ startDate: calendar.startDate, weeks: calendar.weeks, platforms: input.platforms, workload: input.workload, launchDate: input.launchDate }), advice.contentPillars)

const plain = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const describeAdvice = ({ advice, input, calendar }) => `
THE STRATEGY
${advice.overview}
Known for: ${advice.knownFor}
Pillars:
${advice.contentPillars.map((p, i) => `${i + 1}. ${p.name}: ${p.description}`).join('\n')}

${describeSituation(input, calendar)}
${describeRequest(input)}`.trim()

const writePosts = async ({ slots, about, used, note, systemPrompt, facts }) => {
  const written = new Map()
  const taken = new Set(used.map(plain))
  for (let round = 0; round < 2 && written.size < slots.length; round++) {
    const open = slots.filter((s) => !written.has(s.slot))
    const raw = await chat(systemPrompt, `
${about}
${used.length ? `\nALREADY USED, choose other subjects:\n${used.slice(-60).map((t) => `- ${t}`).join('\n')}\n` : ''}${note ? `\nWHAT THE OWNER SAYS ABOUT THE WEEKS SO FAR (let it change what you plan):\n"""${note}"""\n` : ''}
Plan these posts, one for each line:
${open.map((s) => `${s.slot}. week ${s.week}, ${PLATFORM_LABELS[s.platform]}, ${s.isLaunch ? 'THE LAUNCH ITSELF, which goes out on launch day' : `pillar ${s.pillar + 1}`}`).join('\n')}

Return a JSON array with one element for each line, in the same order:
[{
  "slot": 1, "postType": "...", "kind": "...",
  "title": "the subject, specific enough to start writing",
  "hook": "the first line of the post, word for word",
  "points": ["2 or 3 things the post says, each a full thought and not a heading"],
  "closing": "the last line, a question or one next step",
  "needs": "what to have ready, such as a screen recording of ..., or empty when words are enough"
}]
- "postType" by platform: ${describeTypes([...new Set(open.map((s) => s.platform))])}. Mix them.
- "kind" is one of: ${describeKinds()}. Never the same kind twice in a row, and at most one in six is direct-offer.
- "points" are true for this business or for the field. A detail only the owner knows goes in "needs", such as "how many days ahead you take orders".
- Every post has its own subject. The subjects build on each other from week to week: first what the problem is, then how to solve it, then why this business.
`.trim(), { temperature: 0.8, maxTokens: 8000, timeoutMs: 120000 }).catch((err) => {
      if (round) return ''
      throw err
    })
    const answers = listIn(raw)
    for (const s of open) {
      const own = answers.find((a) => Number(a.slot) === s.slot)
      const title = text(own?.title, 200)
      if (!title || taken.has(plain(title))) continue
      const post = {
        title, hook: text(own.hook, 300), points: texts(own.points, 4, 400), closing: text(own.closing, 300), needs: needsOf(own.needs),
      }
      // The first time it may try again. The second time we cut out what is wrong
      if (problemsOf(post, facts).length && !round) continue
      const sound = keepSound(post, facts)
      if (!sound.title || !sound.points.length) continue
      taken.add(plain(title))
      written.set(s.slot, { ...s, ...sound, postType: postTypeFor(s.platform, own.postType), kind: s.isLaunch ? 'direct-offer' : kindOf(own.kind) })
    }
  }
  return written
}

/** What has to happen in a week, from the strategy itself. */
const dueIn = (week, { advice, calendar }) => [
  ...advice.phases.flatMap((p) => p.milestones).filter((m) => m.week === week).map((m) => m.action),
  ...advice.growthTactics.filter((t) => t.week === week).map((t) => `Start "${t.title}": ${t.steps.join(' Then: ')}`),
]

const writeWeeks = async ({ strategy, block, note, about, systemPrompt, facts }) => {
  const { calendar } = strategy
  const weeks = Array.from({ length: block.toWeek - block.fromWeek + 1 }, (_, i) => block.fromWeek + i)
  // Week 1 has its own list in the strategy
  const open = weeks.filter((w) => w > 1)
  const ask = async () => listIn(await chat(systemPrompt, `
${about}
${note ? `\nWHAT THE OWNER SAYS ABOUT THE WEEKS SO FAR (let it change what you plan):\n"""${note}"""\n` : ''}
Plan the work of these weeks beside making posts and answering comments, which is planned already.
${weeks.map((w) => `Week ${w}. Due: ${dueIn(w, strategy).join(' | ') || 'nothing fixed'}`).join('\n')}

Return a JSON array: [{ "week": ${weeks[0]}, "theme": "what this week is about, in up to 8 words", "tasks": [{ "day": 2, "task": "one thing to do, with exactly how", "minutes": 20, "doneWhen": "..." }] }]
- One element for each week. 1 to 3 tasks a week, together at most ${WORKLOADS[strategy.input.workload].taskMinutes} minutes${open.length < weeks.length ? ', but none for week 1, which has its own list' : ''}. "day" is 1 to 7 within the week.
- Break what is due into steps that fit in one sitting. When nothing is due, go on with what was started.
- Never mention making, scheduling or checking the numbers of posts.
`.trim(), { temperature: 0.6, maxTokens: 4000, timeoutMs: 120000 }))
  let answers = await ask()
  const isPlanned = (list) => open.every((w) => list.some((a) => Number(a.week) === w && objects(a.tasks).length))
  if (!isPlanned(answers)) answers = await ask().then((again) => (isPlanned(again) ? again : answers), () => answers)
  answers = objects(keepSound(answers, facts))

  return weeks.map((week) => {
    const own = answers.find((a) => Number(a.week) === week) ?? {}
    const day = (n) => addDays(weekStart(calendar.startDate, week), clamp(Math.round(Number(n)) || 1, 1, 7) - 1)
    let tasks = week === 1
      ? strategy.advice.firstWeek.map((t, i) => ({ id: `first-${i}`, date: day(t.day), task: t.task, minutes: t.minutes, doneWhen: t.doneWhen }))
      : objects(own.tasks).map((t) => ({ date: day(t.day), task: text(t.task), minutes: clamp(Math.round(Number(t.minutes) / 5) * 5 || 20, 5, 120), doneWhen: text(t.doneWhen, 250) })).filter((t) => t.task && !/\bCreate Post\b/i.test(t.task)).slice(0, 4)
    const load = WORKLOADS[strategy.input.workload]
    // What is due never gets lost, even when the model forgot this week
    if (!tasks.length) tasks.push(...dueIn(week, strategy).map((task) => ({ date: day(1), task, minutes: 30, doneWhen: '' })).slice(0, 2))
    if (week > 1) tasks = fitInto(tasks, load.taskMinutes)
    const check = calendar.checkpoints.find((c) => c.week === week)
    if (check) tasks.push({ date: check.date, task: 'Check day. Write down every number on the Targets page and compare it with last time.', minutes: load.reviewMinutes, doneWhen: 'You know which two posts did best, and why you think so.' })
    return {
      week, startDate: weekStart(calendar.startDate, week), theme: text(own.theme, 100),
      tasks: tasks.sort((a, b) => a.date.localeCompare(b.date)).map((t, i) => ({ id: `task-${week}-${i}`, ...t })),
    }
  })
}

const writeBlock = async ({ strategy, block, note, brandVoice, recentPosts }) => {
  const { input, advice } = strategy
  const brand = input.useBrandVoice ? buildVoiceContext(brandVoice) : ''
  const facts = factsIn(brand, input.request, note, ...Object.values(input.followers))
  const systemPrompt = [STRATEGIST, HONESTY_RULES, POSTFLOW, brand, 'Return ONLY valid JSON.'].filter(Boolean).join('\n\n')
  const about = describeAdvice(strategy)
  const slots = slotsOf(strategy).filter((s) => s.week >= block.fromWeek && s.week <= block.toWeek)
  const kept = strategy.plan.filter((b) => b.toWeek < block.fromWeek)
  const used = [...recentPosts, ...kept.flatMap((b) => b.posts.map((p) => p.title))]

  const [written, weeks] = await Promise.all([
    writePosts({ slots, about, used, note, systemPrompt, facts }),
    writeWeeks({ strategy, block, note, about, systemPrompt, facts }),
  ])
  if (written.size < slots.length * 0.7) throw fail('The AI could not finish the plan. Please try again.', 502)

  // The few it left open come from the subjects the strategy already has
  const taken = new Set([...used, ...[...written.values()].map((p) => p.title)].map(plain))
  const posts = slots.map((s) => {
    if (written.has(s.slot)) return written.get(s.slot)
    const pillar = advice.contentPillars[s.pillar]
    const spare = pillar.topics.find((t) => !taken.has(plain(t.title)))
    const title = spare?.title ?? `${pillar.name}: answer a question a customer asked you this week`
    taken.add(plain(title))
    return { ...s, title, hook: '', points: [pillar.description], closing: '', needs: spare?.needs ?? '', postType: postTypeFor(s.platform, spare?.platform === s.platform ? spare.postType : ''), kind: spare?.kind ?? 'faq' }
  })
  return { ...block, note, weeks, posts }
}

// ─── Saving and finding ───────────────────────────────────────────────────────

const recentPostsOf = async (userId) =>
  (await Post.find({ user: userId, status: { $in: ['published', 'scheduled'] } }).sort({ createdAt: -1 }).limit(15).select('content').lean())
    .map((p) => p.content.replace(/\s+/g, ' ').slice(0, 110))

const createStrategy = async (userId, body) => {
  const input = readInput(body)
  const calendar = calendarOf.buildCalendar(input)
  const [brandVoice, recentPosts] = await Promise.all([BrandVoice.findOne({ user: userId }), recentPostsOf(userId)])
  const advice = await writeAdvice({ input, calendar, brandVoice, recentPosts })
  return Strategy.create({ user: userId, brandName: input.useBrandVoice ? brandVoice?.brandName : undefined, input, calendar, advice })
}

const findStrategy = async (userId, id) => {
  const strategy = /^[a-f0-9]{24}$/.test(id) && await Strategy.findOne({ _id: id, user: userId }).lean()
  if (!strategy) throw fail('This strategy no longer exists.', 404)
  return strategy
}

/** Writes the next weeks, or the last ones again when the owner wants them different. */
const planWeeks = async (userId, id, { note, redo } = {}) => {
  const strategy = await findStrategy(userId, id)
  const last = strategy.plan.at(-1)
  if (redo && !last) throw fail('There is nothing to change yet.', 400)
  const block = redo ? { fromWeek: last.fromWeek, toWeek: last.toWeek } : calendarOf.nextBlock(last?.toWeek ?? 0, strategy.calendar.weeks)
  if (!block) throw fail('All weeks are planned already.', 409)

  const [brandVoice, recentPosts] = await Promise.all([BrandVoice.findOne({ user: userId }), recentPostsOf(userId)])
  const part = await writeBlock({ strategy, block, note: String(note ?? '').trim().slice(0, 1000), brandVoice, recentPosts })

  const at = redo ? strategy.plan.length - 1 : strategy.plan.length
  // The ticks belong to the posts and tasks that were there before
  const gone = redo ? [...last.posts.map((p) => `post-${p.slot}`), ...last.weeks.flatMap((w) => w.tasks.map((t) => t.id)).filter((key) => !key.startsWith('first-'))] : []
  // Only when nobody else wrote these weeks in the meantime, in another tab or with a second press
  const saved = await Strategy.findOneAndUpdate(
    { _id: id, user: userId, plan: { $size: strategy.plan.length }, updatedAt: redo ? strategy.updatedAt : { $exists: true } },
    { $set: { [`plan.${at}`]: part }, ...(gone.length ? { $pull: { done: { $in: gone } } } : {}) },
    { new: true }
  ).lean()
  return saved ?? findStrategy(userId, id)
}

const DONE_KEY = /^(post|first)-\d{1,3}$|^task-\d{1,2}-\d{1,2}$/

const setDone = async (userId, id, { key, isDone }) => {
  if (!DONE_KEY.test(key || '')) throw fail('That cannot be ticked off.', 400)
  const saved = await Strategy.findOneAndUpdate({ _id: id, user: userId }, isDone ? { $addToSet: { done: key } } : { $pull: { done: key } }, { new: true }).select('done').lean()
  if (!saved) throw fail('This strategy no longer exists.', 404)
  return saved.done
}

const listStrategies = (userId) =>
  Strategy.find({ user: userId }).sort({ createdAt: -1 }).limit(50)
    .select('brandName input.goals input.platforms input.timeline calendar.startDate calendar.endDate calendar.totalPosts advice.overview done createdAt').lean()

const removeStrategy = async (userId, id) => {
  await findStrategy(userId, id)
  await Strategy.deleteOne({ _id: id, user: userId })
}

module.exports = {
  createStrategy, planWeeks, setDone, listStrategies, findStrategy, removeStrategy,
  readInput, writeAdvice, writeBlock, problemIn, factsIn, keepSound, toolsFor,
}
