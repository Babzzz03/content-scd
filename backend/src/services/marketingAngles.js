/**
 * Marketing angles
 *
 * One batch of generated posts should not be the same idea reworded. Each
 * variation is assigned a different angle, so together they cover awareness,
 * trust, engagement and sales.
 *
 * The briefs avoid anything that invites invented proof. A made-up customer
 * story or statistic published under a real brand is a liability, not content.
 */
const { shuffle } = require('../utils/helpers')

// Keep the ids in step with frontend/lib/post-strategies.ts
const ANGLES = [
  {
    id: 'educate',
    label: 'Quick tip',
    tag: 'Tip',
    goal: 'Awareness',
    brief: 'Give the audience one practical tip or answer they can use today, even if they never buy.',
  },
  {
    id: 'fact',
    label: 'Did you know',
    tag: 'Did you know',
    goal: 'Awareness',
    brief: 'Share one true, well established fact about this field that most customers do not know, then say why it matters to them. It must be common knowledge among professionals. If you are not certain it is true, choose a simpler fact that you are certain of. No statistics, studies or dates unless they are in the profile.',
  },
  {
    id: 'myth-busting',
    label: 'Bust a myth',
    tag: 'Myth or fact',
    goal: 'Trust',
    brief: 'Take a belief customers really hold about this field that is wrong, say plainly why it is wrong, and give the better way to think about it. Never invent a myth nobody believes.',
  },
  {
    id: 'mistakes',
    label: 'Mistakes to avoid',
    tag: 'Avoid this',
    goal: 'Awareness',
    brief: 'Show one to three common mistakes customers make in this field, what each one costs them, and the simple fix. Be helpful, never mocking.',
  },
  {
    id: 'checklist',
    label: 'Checklist',
    tag: 'Save this',
    goal: 'Awareness',
    brief: 'Give a short checklist of three to five steps worth saving, for a decision or task the audience really faces. Each step must be usable on its own.',
  },
  {
    id: 'faq',
    label: 'Answer a question',
    tag: 'You asked',
    goal: 'Trust',
    brief: 'Open with a question a careful customer would ask before buying, then answer it honestly using the brand profile.',
  },
  {
    id: 'comparison',
    label: 'This or that',
    tag: 'Compare',
    goal: 'Leads',
    brief: 'Compare two real options the customer chooses between, say who each one suits, and help them decide. Never name or attack a competitor.',
  },
  {
    id: 'problem-solution',
    label: 'Solve a problem',
    tag: 'Solved',
    goal: 'Leads',
    brief: 'Name one specific frustration the audience has, show you understand it, then show how the brand removes it.',
  },
  {
    id: 'relatable-story',
    label: 'Relatable moment',
    tag: 'Been there',
    goal: 'Engagement',
    brief: 'Paint a small everyday scene the audience will recognise. Address the reader as "you". Do not present it as something that really happened to a named person or customer.',
  },
  {
    id: 'conversation',
    label: 'Start a conversation',
    tag: 'Your say',
    goal: 'Engagement',
    brief: 'Take a clear, friendly position or offer a fun either/or choice that people in this audience will want to answer.',
  },
  {
    id: 'behind-the-scenes',
    label: 'Behind the scenes',
    tag: 'Behind the scenes',
    goal: 'Trust',
    brief: 'Show the care, process or thinking behind what the brand does. Use only details found in the brand profile or topic.',
  },
  {
    id: 'direct-offer',
    label: 'Direct offer',
    tag: 'Order now',
    goal: 'Sales',
    brief: 'Lead with the outcome the customer gets, then make one clear invitation to buy, book or message. No fake urgency and no invented discounts.',
  },
]

/**
 * Pick `count` angles. With `strategyId` they all use the kind the user chose.
 * Otherwise each serves a different goal before any goal repeats, so a batch
 * can never be three sales pitches or three tips.
 */
const pickAngles = (count, strategyId) => {
  const chosen = ANGLES.find((a) => a.id === strategyId)
  if (chosen) return Array(count).fill(chosen)

  const picked = []
  while (picked.length < count) {
    const pool = shuffle(ANGLES)
    const goals = new Set()
    const varied = pool.filter((a) => !goals.has(a.goal) && goals.add(a.goal))
    picked.push(...varied, ...pool.filter((a) => !varied.includes(a)))
  }
  return picked.slice(0, count)
}

const describeAngles = (angles) => {
  const sameKind = angles.length > 1 && angles.every((a) => a.id === angles[0].id)
  const intro = sameKind
    ? 'Every variation is this kind of post, each about a DIFFERENT subject:'
    : 'Each variation MUST follow its own marketing strategy, in this exact order:'
  const list = (sameKind ? [angles[0]] : angles).map((a, i) => `${i + 1}. "${a.id}" (goal: ${a.goal}): ${a.brief}`)
  return `
${intro}
${list.join('\n')}
Set "strategyId" on each element to the id of the strategy it follows.
Every post must leave the reader with something useful even if they never buy, and must clearly belong to this brand's field.
Tips, facts, myths, mistakes, checklists and comparisons teach about the FIELD ITSELF: the products, how to choose,
use, store or enjoy them, and the moments people buy them for. Use everyday professional knowledge that any expert in
the field would agree with. How to order, delivery details and how the brand confirms orders are NOT the subject of
these posts, and the brand gets one short closing line at most.
`.trim()
}

/** Label each post with its angle. Falls back to position if the id is missing. */
const attachStrategies = (posts, angles) => posts.map(({ strategyId, ...post }, i) => {
  const angle = angles.find((a) => a.id === strategyId) || angles[i]
  return angle ? { ...post, strategy: { id: angle.id, label: angle.label, goal: angle.goal, tag: angle.tag } } : post
})

module.exports = { ANGLES, pickAngles, describeAngles, attachStrategies }
