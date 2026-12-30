const { test } = require('node:test')
const assert = require('node:assert/strict')

process.env.DEEPSEEK_API_KEY ||= 'test'
const { findHabits, tidyReply, isTooShort } = require('../replyVoice')

test('replies a person would type are left alone', () => {
  for (const reply of ['congratulations!! how are the legs now', 'and they send the brief on Friday evening', 'So sorry for your loss.', 'we do those, happy to help', 'you woke up to catch am before e go 😂']) {
    assert.deepEqual(findHabits(reply), [], reply)
  }
})

test('the habits that give a bot away are caught', () => {
  for (const reply of [
    'Great post, thanks for sharing', 'One thing worth knowing: rates move fast', "That's exactly why we built it",
    'Call or WhatsApp to order today', 'I always say Saturday and it never happens', "It's not about price, it's about trust",
    "there's a spot on Admiralty Way, ask for theirs", 'Naira in under 60 seconds ⚡', 'so true 😂🔥', '🎂', 'love this #lagos', 'nice one — well done',
  ]) assert.notDeepEqual(findHabits(reply), [], reply)
})

test('repeating the post back is caught', () => {
  const post = 'Finally closed our first enterprise client after 14 months of building'
  assert.ok(findHabits('14 months is a long time', { post }).length)
  assert.deepEqual(findHabits('congrats! what did they need built?', { post }), [])
})

test('someone who is hurting gets sympathy and nothing more', () => {
  assert.deepEqual(findHabits('So sorry, thinking of you.', { isHurting: true }), [])
  for (const reply of ['Is there someone with you today?', 'Take it one day at a time', 'So sorry 😢', 'we can send a small cake']) {
    assert.ok(findHabits(reply, { isHurting: true }).length, reply)
  }
})

test('the business stays out of comments where nobody asked', () => {
  assert.ok(findHabits('we can help with cake', { noPitch: true }).length)
  assert.ok(findHabits('CreedPay does this', { noPitch: true, brandName: 'CreedPay' }).length)
})

test('only quotes around the whole reply are removed', () => {
  assert.equal(tidyReply('"so good"'), 'so good')
  assert.equal(tidyReply('"Guaranteed" and "slots closing" together'), '"Guaranteed" and "slots closing" together')
  assert.equal(tidyReply('nice — really'), 'nice, really')
})

test('posts with nothing in them are not answered', () => {
  assert.equal(isTooShort('monday.'), true)
  assert.equal(isTooShort('#lagos #cake https://x.co/a'), true)
  assert.equal(isTooShort('New apartment, no furniture'), false)
})
