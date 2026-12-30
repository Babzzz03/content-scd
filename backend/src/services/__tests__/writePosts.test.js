const test = require('node:test')
const assert = require('node:assert/strict')
const { OpenAI } = require('openai')

process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'test'

// ─── Fake model ───
const answers = []
let asked = 0
const { Completions } = OpenAI.Chat
Completions.prototype.create = async () => ({ choices: [{ message: { content: (asked++, answers.shift()) } }] })

const { generateLinkedInPost } = require('../deepseek.service')

const post = (content) => ({ strategyId: 'educate', content })
const ask = (...list) => {
  answers.splice(0, answers.length, ...list)
  asked = 0
  return generateLinkedInPost({ topic: 'bread', count: 2, strategyId: 'educate' })
}

test('a broken or short answer is asked for once more', async () => {
  const good = JSON.stringify([post('a'), post('b')])
  assert.equal((await ask('[{"content": "a"}}]', good)).length, 2)
  assert.equal((await ask(JSON.stringify(post('only one')), good)).length, 2)
  assert.equal(asked, 2)
  await ask(good, good)
  assert.equal(asked, 1)
})

test('one post is better than none, and nothing usable is an error', async () => {
  assert.equal((await ask(JSON.stringify(post('only one')), 'sorry')).length, 1)
  await assert.rejects(ask('sorry', 'sorry'), /Unexpected format/)
})
