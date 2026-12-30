/**
 * ReplyVoice
 *
 * What makes a reply read like a person wrote it, and the checks that catch it
 * when it does not. Asking the model nicely is not enough: it slides back into
 * the same few habits, so every reply is also checked here in code.
 */

const MAX_WORDS = 30

// ─── Instructions ─────────────────────────────────────────────────────────────

const REPLY_VOICE = `
HOW IT SHOULD SOUND:
- Like the person who runs the business's page, typing on a phone between other things. Plain words. Half a sentence is fine.
- Answer the PERSON, not the post. They know what they wrote, so never repeat it back, quote it, or sum it up. Go straight to your reaction.
- One thought, then stop. No second sentence that explains the first.
- Ordinary beats clever. No sayings, no poetry, no neat closing line, no wise observation about life.
- Match how they write. Lower case and loose if they are. Never force slang or Pidgin they did not use.
- If you ask something, ask what a curious friend would ask, in a few words. Never a survey question, never one with options.
- Give advice only when they asked for it.
- You have no life of your own to tell: no "I always", "for me", "mine", "same here". Congratulate, sympathise, joke or ask instead.
- You can only read the words. You have not seen the photo or video, heard the song, tasted the food or opened the link, so never react to how any of it looks, sounds or tastes.
- Read it twice. Know what already happened, what is still to come, and whether they are joking.
- If the post asks what people do or prefer, you have no answer of your own to give. Ask them back, or make a light joke about the choice.
- Never say what people "always" or "every year" do. You do not know.
- At most one emoji, and leave it out more often than not. None on LinkedIn.

WHAT PEOPLE ACTUALLY WRITE, next to what a bot writes:
Post: "Power has been out since yesterday and my freezer is full of fish"
  bot: "A full freezer and no light is a brutal combo. That's the part nobody warns you about."
  person: "ah no, all that fish 😩 is it back yet?"
Post: "Passed my driving test on the 4th try!!"
  bot: "Four tries and you never gave up. That's real determination. What kept you going?"
  person: "congratulations!! who's getting the first ride"
Post: "Why do clients always want it by Monday"
  bot: "The Monday deadline is always loud. Setting boundaries early can help."
  person: "and they send the brief on Friday evening"
Post: "We're hiring our first designer"
  bot: "Hiring your first designer is a huge milestone. What qualities matter most to you?"
  person: "Exciting. Remote, or do they need to be in Lagos?"
Post: "Lost my dad last night."
  bot: "Losing a parent is one of the hardest things. Take it one day at a time."
  person: "So sorry for your loss."
These show the feel only. Never reuse their wording.
`.trim()

/** For posts about grief, illness or trouble. Anything beyond kindness reads as cold there. */
const KINDNESS_RULE = 'If the post is about a death, illness, an accident or someone who is clearly hurting: a few plain words of sympathy and nothing else. No question, no advice, no idea for how to spend the day, no product, no emoji.'

/**
 * Automated comments have nobody reading them first, so whether to speak at all
 * is asked on its own. Asked together with the writing, the model writes anyway.
 */
const SKIP_RULE = `
You decide whether a small business may leave a friendly comment under a stranger's post. Answer with one word: COMMENT or SKIP.

SKIP when the post is:
- about politics, government, religion, tribe, war, crime or protests, or an argument between people
- about a death, someone who is gone or missed, illness, an accident, a breakup, money trouble or anyone who is hurting
- an advert, a giveaway, "DM me", guaranteed returns, or anything that looks like a scam
- from another business selling the same thing
- sexual, hateful or insulting
- mostly about a child, unless it is a simple celebration
- too short or unclear to say anything real about, or in a language you do not understand well
Otherwise COMMENT. Everyday wins, jokes, small complaints, questions, work and plans are all fine. Nigerian Pidgin is fine.
`.trim()

// ─── Variety ──────────────────────────────────────────────────────────────────

const pick = (list) => list[Math.floor(Math.random() * list.length)]

// Real comment sections are mostly very short, with a longer one now and then
const LENGTHS = ['2 to 5 words', '3 to 7 words', '5 to 9 words', '6 to 12 words', '8 to 14 words', 'one or two short sentences, 10 to 20 words']

const MOVES = {
  comment: ['a gut reaction', 'a gut reaction', 'be glad with them, or feel for them', 'a light joke, if the post is light', 'a short curious question', 'add one small detail that fits'],
  question: ['a short curious question'],
  insight: ['add one small, useful detail they did not mention'],
}

const pickLength = () => pick(LENGTHS)
const pickMove = (type) => pick(MOVES[type] || MOVES.comment)

// ─── Checking ─────────────────────────────────────────────────────────────────

const HABITS = [
  [/\b(hits?|hit) different(ly)?\b|\bis (so |always |pretty |just )?loud\b|\bspeaks volumes\b|\bsays (a lot|it all|everything)\b|\bchef'?s kiss\b|\bthat'?s the dream\b/i, 'a stock phrase'],
  [/\bnobody (warns|tells|talks|mentions|prepares)\b|\bno one (warns|tells|talks|mentions|prepares)\b|\bpeople (miss|forget|overlook|underestimate)\b/i, '"the part nobody talks about"'],
  [/\b(that'?s|this is|it'?s|is) (exactly )?the (part|bit|kind of thing|sort of thing)\b|\bthe \w+ part is\b|\bis (the part|where (it|the))\b/i, 'explaining what "the part" is'],
  [/\bthere'?s something (about|special)\b|\bsuch an? (great|sweet|lovely|beautiful|powerful|good|amazing) \w+|\bmakes all the difference\b|\bwhat (really )?matters( most)?\b|\bat the end of the day\b/i, 'an empty compliment or saying'],
  [/\b(real|true|pure) (grit|determination|dedication|hustle|talent)\b|\bno small (thing|feat)\b|\bmilestone\b|\bjourney\b|\btestament\b|\bresonat|\bkudos\b|\bgame.?changer\b|\binspiring\b|\brelatable\b/i, 'speech-writer words'],
  [/^(great|love|loving|so true|so valid|amazing|awesome|well said|spot on|absolutely|totally|couldn'?t agree|this is so|what an? (great|amazing|lovely))\b/i, 'a generic opener'],
  [/^(one thing|quick (one|question|tip)|worth \w+ing|(pro )?tip|honest(ly)?( question)?[,:]|fun fact|genuine question|curious[,:]|next time)\b/i, 'a label or lecture at the start'],
  [/\b(isn'?t|not|wasn'?t) (just |only |really )?(about )?[^.,!?]{2,35}[,.] ?(it'?s|it is|but)\b/i, 'the "not this, but that" pattern'],
  [/\b(call|whatsapp|message|dm|text) (or|us|\w+ to order|and we)\b|\border (now|today|online)\b|\bto order\b|\bcheck (us )?out\b|\bvisit (us|our)\b|\blink in\b|https?:|\bwww\./i, 'an advert'],
  [/\bbuilt \w+ (to|for)\b|\bthat'?s (exactly )?why we\b|\bsounds like your kind of\b/i, 'a sales pitch'],
  [/\bi (always|never|keep|kept|once|tried|used to|remember|love|bought|had|have|did|was)\b|\bi'?ve\b|\bfor me\b|\bmine\b|\bme too\b|\bsame here\b|\bmy (own|first|last|favou?rite|mum|mom|dad|friend|kids?|wife|husband|cake|phone)\b/i, 'a personal story a business cannot have'],
  [/\bexactly why\b|\bis (the )?proof (that|of)\b|\bin under \d|\btry (it|us)\b|⚡/i, 'a sales pitch'],
  [/\bthere'?s an? (\w+ )?(spot|place|shop|vendor|bakery|guy)\b|\bask for (the|their|a)\b/i, 'recommending a place you cannot know about'],
  [/\b(paying|pays?|gets?|got|kills?|helps?|saves?) me\b|^\W*\w+ (always|every time)\b/i, 'a personal habit a business cannot have'],
  [/\b(catches|gets|trips|fools) (people|everyone|everybody|folks|them)\b/i, 'a claim about people it cannot know'],
  [/\bso i (know|can)\b/i, 'a personal story a business cannot have'],
  [/\b(looks?|sounds?|smells?|tastes?) (so |too |really |absolutely |very )?(good|great|amazing|delicious|beautiful|lovely|stunning|perfect|incredible|yummy|gorgeous)\b|\b(lovely|great|beautiful|nice|gorgeous) (photo|shot|pic|picture|colou?rs?|view)\b|\bgets (me|us) every time\b/i, 'reacting to a photo, sound or taste you never had'],
  [/#\w/, 'a hashtag'],
  [/—|–|--|;/, 'a dash or semicolon'],
  [/["“][^"”]{2,60}["”]/, 'quoting their words back'],
]

const words = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean)
const SMALL_WORDS = new Set('a an the and or but of to in on at for from with by is are was were be been it this that i you we they my your our their me us so as not no do did have has had will would can just'.split(' '))

/** Opening by repeating a detail from the post is the commonest sign of a bot. */
const echoes = (text, post) => {
  if (!post) return false
  const source = ` ${words(post).join(' ')} `
  const start = words(text).slice(0, 7)
  return start.some((word, i) => {
    const next = start[i + 1]
    if (!next || (SMALL_WORDS.has(word) && SMALL_WORDS.has(next))) return false
    if (/\d/.test(word) && source.includes(` ${word} ${next} `)) return true
    const third = start[i + 2]
    return !!third && [word, next, third].filter((w) => !SMALL_WORDS.has(w)).length > 1 && source.includes(` ${word} ${next} ${third} `)
  })
}

/** Everything about a reply that would make a reader think "bot". Empty means it is fine. */
const findHabits = (text, { post = '', platform = '', noPitch = false, brandName = '', isHurting = false } = {}) => {
  const found = HABITS.filter(([pattern]) => pattern.test(text)).map(([, name]) => name)
  const emoji = text.match(/\p{Extended_Pictographic}/gu) || []
  if (words(text).length > MAX_WORDS) found.push(`longer than ${MAX_WORDS} words`)
  if (emoji.length > (platform === 'linkedin' ? 0 : 1)) found.push(platform === 'linkedin' ? 'an emoji on LinkedIn' : 'more than one emoji')
  if (noPitch && (/\b(we|we'll|we're|our|us)\b/i.test(text) || (brandName && text.toLowerCase().includes(brandName.toLowerCase())))) found.push('talking about the business when nobody asked')
  if (!/\p{L}{2}/u.test(text)) found.push('no words in it')
  if (isHurting && (/\?/.test(text) || emoji.length || words(text).length > 14 || /\b(try|maybe|you (can|could|should)|we (can|do|have)|take|spend)\b/i.test(text))) found.push('anything beyond a few plain words of sympathy to someone who is hurting (no question, no advice, no emoji)')
  if (echoes(text, post)) found.push('repeating their post back to them')
  return found
}

/** Habits can be matched in code. Whether a reply is true needs a reader. */
const TRUTH_RULE = `
You check replies a small business is about to leave under someone's post. The business read only the words of the post. It has NOT seen any photo or video, heard any audio, tasted anything or opened any link.

A reply FAILS when it:
- misunderstands the post: wrong about who did what, what already happened, what they meant, or answers something they did not say
- reacts to how something looks, sounds or tastes, or to any detail that is not in the words
- claims something the business did, owns, feels or prefers ("gets me every time", "email first", "transcript always")
- states something about the business that is not in its profile, or promises anything
- states a fact about the world that may be wrong, or names a person, shop or place the post did not mention
- would make the writer ask "did they even read this?"
Jokes, guesses said as guesses, sympathy, congratulations and questions are fine. Do not fail a reply for being short, casual or plain.

Return ONLY JSON, one item per reply in the same order:
[{ "why": "under 12 words on how it fits or fails", "ok": true }]
`.trim()

/** Straight apostrophes and no wrapping quotes: phones type them, and models love the curly ones. */
const tidyReply = (text) => {
  const plain = String(text ?? '').replace(/[‘’]/g, "'").replace(/\s*[—–]\s*|\s*--\s*/g, ', ').replace(/\s+/g, ' ').trim()
  return plain.replace(/^(["“])([^"“”]*)["”]$/, '$2').trim()
}

const isSkip = (text) => /^\W*skip\b/i.test(String(text).trim())

/** One word, or only tags and links: there is nothing there to answer. */
const isTooShort = (post) => words(String(post).replace(/[#@]\S+|https?:\S+/g, ' ')).length < 3

module.exports = { REPLY_VOICE, KINDNESS_RULE, SKIP_RULE, TRUTH_RULE, pickLength, pickMove, findHabits, tidyReply, isSkip, isTooShort }
