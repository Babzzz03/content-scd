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

const ANGLES = [
  {
    id: 'educate',
    label: 'Teach something',
    goal: 'Awareness',
    brief: 'Give the audience one practical tip or answer they can use today, even if they never buy.',
  },
  {
    id: 'problem-solution',
    label: 'Solve a problem',
    goal: 'Leads',
    brief: 'Name one specific frustration the audience has, show you understand it, then show how the brand removes it.',
  },
  {
    id: 'relatable-story',
    label: 'Relatable moment',
    goal: 'Engagement',
    brief: 'Paint a small everyday scene the audience will recognise. Address the reader as "you". Do not present it as something that really happened to a named person or customer.',
  },
  {
    id: 'myth-busting',
    label: 'Bust a myth',
    goal: 'Trust',
    brief: 'Take a common wrong belief in this field, say plainly why it is wrong, and give the better way to think about it.',
  },
  {
    id: 'behind-the-scenes',
    label: 'Behind the scenes',
    goal: 'Trust',
    brief: 'Show the care, process or thinking behind what the brand does. Use only details found in the brand profile or topic.',
  },
  {
    id: 'conversation',
    label: 'Start a conversation',
    goal: 'Engagement',
    brief: 'Take a clear, friendly position or offer a fun either/or choice that people in this audience will want to answer.',
  },
  {
    id: 'direct-offer',
    label: 'Direct offer',
    goal: 'Sales',
    brief: 'Lead with the outcome the customer gets, then make one clear invitation to buy, book or message. No fake urgency and no invented discounts.',
  },
]

/** Pick `count` angles at random, repeating only once all have been used. */
const pickAngles = (count) => {
  const picked = []
  while (picked.length < count) picked.push(...shuffle(ANGLES))
  return picked.slice(0, count)
}

const describeAngles = (angles) => `
Each variation MUST follow a different marketing strategy, in this exact order:
${angles.map((a, i) => `${i + 1}. "${a.id}" (goal: ${a.goal}): ${a.brief}`).join('\n')}
Set "strategyId" on each element to the id of the strategy it follows.
`.trim()

/** Label each post with its angle. Falls back to position if the id is missing. */
const attachStrategies = (posts, angles) => posts.map(({ strategyId, ...post }, i) => {
  const angle = angles.find((a) => a.id === strategyId) || angles[i]
  return angle ? { ...post, strategy: { id: angle.id, label: angle.label, goal: angle.goal } } : post
})

module.exports = { ANGLES, pickAngles, describeAngles, attachStrategies }
