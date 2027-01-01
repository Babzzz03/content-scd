/**
 * The part of a strategy that has to be exact: dates, how many posts, where they
 * go, how long the work takes and what to measure.
 *
 * The AI used to write all of this. It gave "Days 1-30" without a date, pillars
 * that added up to 5 posts beside a roadmap that said 3, and targets such as
 * "500 clicks" that nobody had worked out. Now it is counted here, and the AI is
 * told the outcome.
 *
 * Days are plain "2027-01-04" strings. Nothing here depends on a time zone.
 */
const { clamp } = require('../utils/helpers')

const DAY_MS = 864e5
const PLATFORM_LABELS = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram' }
const WEEKS = { '1-month': 4, '3-months': 13, '6-months': 26, '1-year': 52 }
/** A day by day plan is made this many weeks at a time, so the next part can use what was learned */
const BLOCK_WEEKS = 4

// The minutes add up to the time the owner said they have: 2, 5 or 10 hours
const WORKLOADS = {
  light: { hours: 2, posts: 3, postMinutes: 15, replyDays: 3, replyMinutes: 10, replies: 3, taskMinutes: 30, reviewMinutes: 15 },
  steady: { hours: 5, posts: 5, postMinutes: 25, replyDays: 5, replyMinutes: 15, replies: 4, taskMinutes: 75, reviewMinutes: 25 },
  full: { hours: 10, posts: 8, postMinutes: 30, replyDays: 5, replyMinutes: 30, replies: 8, taskMinutes: 170, reviewMinutes: 40 },
}

/** Somewhere to start. After a few weeks their own numbers know better */
const TIMES = { x: ['12:00', '17:00'], linkedin: ['08:30', '12:00'], instagram: ['18:30', '12:30'] }

// ─── Days ─────────────────────────────────────────────────────────────────────

const toMs = (day) => Date.parse(`${day}T00:00:00Z`)
const addDays = (day, count) => new Date(toMs(day) + count * DAY_MS).toISOString().slice(0, 10)
const weekdayOf = (day) => new Date(toMs(day)).getUTCDay()
const isDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day || '') && !Number.isNaN(toMs(day)) && addDays(day, 0) === day
const daysBetween = (from, to) => Math.round((toMs(to) - toMs(from)) / DAY_MS)
// Some versions of Node put a comma after the weekday
const sayDay = (day) => new Date(toMs(day)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(',', '')

const weekStart = (startDate, week) => addDays(startDate, (week - 1) * 7)
const weekEnd = (startDate, week) => addDays(startDate, week * 7 - 1)
/** Which week a day falls in, or null when it is outside the plan. */
const weekOf = (startDate, day, weeks) => {
  const week = Math.floor(daysBetween(startDate, day) / 7) + 1
  return week >= 1 && week <= weeks ? week : null
}

// ─── Phases and check days ────────────────────────────────────────────────────

const planPhases = (startDate, weeks) => {
  const first = Math.max(1, Math.round(weeks * 0.25))
  const last = Math.max(1, Math.round(weeks * 0.3))
  return [['Foundation', 1, first], ['Growth', first + 1, weeks - last], ['Scale', weeks - last + 1, weeks]]
    .map(([name, fromWeek, toWeek]) => ({ name, fromWeek, toWeek, startDate: weekStart(startDate, fromWeek), endDate: weekEnd(startDate, toWeek) }))
}

const planCheckpoints = (startDate, weeks) => {
  const due = []
  for (let week = BLOCK_WEEKS; week < weeks - 1; week += BLOCK_WEEKS) due.push(week)
  return [...due, weeks].map((week) => ({ week, date: weekEnd(startDate, week) }))
}

/** The weeks the next part of the day by day plan covers, or null when all are planned. */
const nextBlock = (plannedWeeks, weeks) => {
  const left = weeks - plannedWeeks
  if (left <= 0) return null
  // One lonely week at the end goes with the weeks before it
  const length = left === BLOCK_WEEKS + 1 ? left : Math.min(left, BLOCK_WEEKS)
  return { fromWeek: plannedWeeks + 1, toWeek: plannedWeeks + length }
}

// ─── Posts ────────────────────────────────────────────────────────────────────

// 0 is Sunday. A day that is listed twice gets two posts
const POST_DAYS = { light: [2, 4, 6], steady: [1, 2, 3, 4, 5], full: [1, 2, 2, 3, 4, 4, 5, 6] }
// LinkedIn is quiet at the weekend
const LINKEDIN_DAYS = { light: [2, 3, 4], steady: [1, 2, 3, 4, 5], full: [1, 2, 2, 3, 3, 4, 4, 5] }

/** Every post of the plan: its number, week, day, time and platform. One of them falls on launch day. */
const planSlots = ({ startDate, weeks, platforms, workload, launchDate }) => {
  const onlyLinkedIn = platforms.every((p) => p === 'linkedin')
  const days = (onlyLinkedIn ? LINKEDIN_DAYS : POST_DAYS)[workload]
  const used = Object.fromEntries(platforms.map((p) => [p, 0]))
  const slots = []
  for (let week = 1; week <= weeks; week++) {
    const perDay = {}
    for (let i = 0; i < 7; i++) {
      const date = addDays(weekStart(startDate, week), i)
      for (const _ of days.filter((d) => d === weekdayOf(date))) {
        const isSaturday = weekdayOf(date) === 6
        // Whoever had the fewest so far, so the platforms stay even over the whole plan
        const platform = platforms
          .filter((p) => !isSaturday || p !== 'linkedin')
          .sort((a, b) => used[a] - used[b] || platforms.indexOf(a) - platforms.indexOf(b))[0]
        const nth = (perDay[`${date}${platform}`] = (perDay[`${date}${platform}`] ?? -1) + 1)
        used[platform]++
        slots.push({ slot: slots.length + 1, week, date, time: TIMES[platform][nth], platform })
      }
    }
  }
  if (launchDate) {
    const distance = (s) => Math.abs(daysBetween(s.date, launchDate))
    const nearest = slots.filter((s) => s.week === weekOf(startDate, launchDate, weeks)).sort((a, b) => distance(a) - distance(b))[0]
    if (nearest) Object.assign(nearest, { date: launchDate, isLaunch: true })
  }
  return slots
}

/**
 * Gives every post a pillar, by the weight of each one, spread out so the same
 * pillar does not come in a row. Always the same answer for the same input, so a
 * plan made in parts fits together.
 */
const spreadPillars = (slots, pillars) => {
  const total = pillars.reduce((sum, p) => sum + p.share, 0)
  const credit = pillars.map(() => 0)
  return slots.map((slot) => {
    pillars.forEach((p, i) => { credit[i] += p.share })
    const pillar = credit.indexOf(Math.max(...credit))
    credit[pillar] -= total
    return { ...slot, pillar }
  })
}

// ─── What to measure ──────────────────────────────────────────────────────────

const MONTHLY_GROWTH = 0.05
const FEWEST_A_MONTH = 15

/** A number to work towards. Never presented as what will happen. */
const followerGoal = (followers, weeks) => {
  const months = weeks / (52 / 12)
  return Math.round(Math.max(followers * (1 + MONTHLY_GROWTH) ** months, followers + FEWEST_A_MONTH * months))
}

const WHERE_TO_LOOK = {
  x: 'X: the view count is under each of your posts',
  instagram: 'Instagram: Professional dashboard, then Insights',
  linkedin: 'LinkedIn: the numbers under each of your posts, or Analytics on a company page',
}

const buildTargets = ({ goals, platforms, followers = {}, startDate, endDate, weeks, workload, slots, launchDate }) => {
  const load = WORKLOADS[workload]
  const where = platforms.map((p) => WHERE_TO_LOOK[p]).join('. ')
  const baselineEnd = sayDay(weekEnd(startDate, 2))
  const end = sayDay(endDate)
  const fromBaseline = (what) => `Write down ${what} in weeks 1 and 2, up to ${baselineEnd}. Aim for 20% more in the last two weeks.`

  const targets = [
    {
      metric: 'Posts published', isInYourHands: true,
      target: `${load.posts} every week, ${slots.length} by ${end}`,
      howToMeasure: 'Count them on the Schedule page.',
      ifBehind: 'Post less often for two weeks rather than stopping. Two good posts a week beat none.',
    },
    {
      metric: 'Comments under other people\'s posts', isInYourHands: true,
      target: `${load.replies} a day on ${load.replyDays} days a week, about ${load.replies * load.replyDays} every week`,
      howToMeasure: 'PostFlow counts the ones you send from "Comment on other people\'s posts".',
      ifBehind: 'Do them right after your own post goes out, while you are online anyway.',
    },
  ]
  const byGoal = {
    'grow-followers': () => platforms.map((p) => {
      const now = followers[p]
      const label = PLATFORM_LABELS[p]
      return {
        metric: `Followers on ${label}`,
        target: Number.isFinite(now)
          ? `From ${now.toLocaleString('en-GB')} to ${followerGoal(now, weeks).toLocaleString('en-GB')} by ${end}`
          : `Write down your number on ${sayDay(startDate)}, then aim for 5% more every month`,
        howToMeasure: `Look at your ${label} profile on each check day. This is a goal to work towards, not a forecast. After four weeks your own pace is the better guide.`,
        ifBehind: `Look at which post brought the most profile visits and make two more like it. Comment more under posts your customers read.`,
      }
    }),
    'increase-engagement': () => [{
      metric: 'Likes, comments and saves for each post',
      target: fromBaseline('the average for each post'),
      howToMeasure: where,
      ifBehind: 'End more posts with a question that takes a few words to answer, and reply to every comment the same day.',
    }],
    'drive-traffic': () => [{
      metric: 'Website visits from social media',
      target: fromBaseline('the visits'),
      howToMeasure: 'Google Analytics: Reports, then Acquisition, then Traffic acquisition, and look for Organic Social.',
      ifBehind: 'Give people one reason to click in the first two lines, and check that the link in your profile opens the right page.',
    }],
    'product-launch': () => [{
      metric: 'Orders or sign-ups from the launch',
      target: launchDate
        ? `Decide your number before ${sayDay(launchDate)}, then count for the 7 days up to ${sayDay(addDays(launchDate, 6))}`
        : 'Decide your number before launch day, then count for the 7 days after it',
      howToMeasure: 'Ask every new customer where they found you, and write it down.',
      ifBehind: 'Message the people who commented on your launch posts, one by one. They already showed interest.',
    }],
    'brand-awareness': () => [{
      metric: 'People reached with each post',
      target: fromBaseline('the average views for each post'),
      howToMeasure: where,
      ifBehind: 'Rewrite the first line. Most people decide there whether to read on.',
    }],
    'lead-generation': () => [{
      metric: 'Enquiries from social media',
      target: fromBaseline('how many messages and calls came in'),
      howToMeasure: 'Keep one list with the date, the name and which post they came from.',
      ifBehind: 'Say in plain words what to do next, such as "send us a message with your size", in every second post.',
    }],
  }
  return [...targets, ...goals.flatMap((goal) => byGoal[goal]?.() ?? [])]
}

// ─── All of it together ───────────────────────────────────────────────────────

const buildCalendar = ({ startDate, timeline, platforms, workload, goals, followers, launchDate }) => {
  const weeks = WEEKS[timeline]
  const load = WORKLOADS[workload]
  const endDate = weekEnd(startDate, weeks)
  const slots = planSlots({ startDate, weeks, platforms, workload, launchDate })
  return {
    startDate, endDate, weeks,
    postsPerWeek: load.posts,
    totalPosts: slots.length,
    postsByPlatform: Object.fromEntries(platforms.map((p) => [p, slots.filter((s) => s.platform === p).length])),
    hoursPerWeek: load.hours,
    routine: [
      { task: `Make and schedule ${load.posts} posts`, detail: `About ${load.postMinutes} minutes each`, minutes: load.posts * load.postMinutes },
      { task: `Reply to your comments, and leave ${load.replies} under other people's posts`, detail: `${load.replyMinutes} minutes on ${load.replyDays} days`, minutes: load.replyDays * load.replyMinutes },
      { task: 'Do the tasks of the week', detail: 'They are in the day by day plan', minutes: load.taskMinutes },
      { task: 'Look at what worked and choose what to do more of', detail: 'Once a week', minutes: load.reviewMinutes },
    ],
    phases: planPhases(startDate, weeks),
    checkpoints: planCheckpoints(startDate, weeks),
    targets: buildTargets({ goals, platforms, followers, startDate, endDate, weeks, workload, slots, launchDate }),
    launchWeek: launchDate ? weekOf(startDate, launchDate, weeks) : null,
  }
}

const clampWeek = (week, { fromWeek, toWeek }) => clamp(Math.round(Number(week)) || fromWeek, fromWeek, toWeek)

module.exports = {
  WEEKS, WORKLOADS, PLATFORM_LABELS,
  isDay, addDays, daysBetween, weekdayOf, sayDay, weekStart, weekEnd, weekOf, clampWeek,
  planPhases, planCheckpoints, nextBlock, planSlots, spreadPillars, followerGoal, buildTargets, buildCalendar,
}
