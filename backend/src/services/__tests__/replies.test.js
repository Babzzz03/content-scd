const { test, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const OpenAI = require('openai')

process.env.DEEPSEEK_API_KEY ||= 'test'
const { generateContextualReply, generateReply } = require('../deepseek.service')

// Every call goes through one method of the SDK, so the answers can be scripted
const proto = Object.getPrototypeOf(new OpenAI({ apiKey: 'test' }).chat.completions)
const original = proto.create
afterEach(() => { proto.create = original })

/** `answers` maps the kind of call to what the model says. */
const script = (answers) => {
  const calls = []
  proto.create = async ({ messages: [{ content }] }) => {
    const kind = /COMMENT or SKIP/.test(content) ? 'decide' : /^You check replies/.test(content) ? 'check' : /^You fix/.test(content) ? 'fix' : 'write'
    calls.push(kind)
    const answer = answers[kind]
    if (answer instanceof Error) throw answer
    return { choices: [{ message: { content: typeof answer === 'string' ? answer : JSON.stringify(answer) } }] }
  }
  return calls
}
const post = 'I baked an apple pie with my kids this afternoon'

test('a post to be left alone is never written about', async () => {
  const calls = script({ decide: 'SKIP' })
  assert.equal(await generateContextualReply({ tweetText: post }), '')
  assert.deepEqual(calls, ['decide'])
})

test('a true reply is used as it is', async () => {
  script({ decide: 'COMMENT', write: 'who ate the first slice?', check: [{ why: 'fits', ok: true }] })
  assert.equal(await generateContextualReply({ tweetText: post }), 'who ate the first slice?')
})

test('a reply that stays untrue is never sent', async () => {
  const calls = script({ decide: 'COMMENT', write: 'that crust is golden', check: [{ why: 'has not seen the pie', ok: false }], fix: ['such golden crust'] })
  assert.equal(await generateContextualReply({ tweetText: post }), '')
  assert.ok(calls.includes('fix'))
})

test('an automatic reply that cannot be checked is not sent', async () => {
  script({ decide: 'COMMENT', write: 'who ate the first slice?', check: new Error('down') })
  await assert.rejects(generateContextualReply({ tweetText: post }))
})

test('a false suggestion is left out and the good ones stay', async () => {
  const replies = [{ reply: 'who ate the first slice?', tone: 'curious_question' }, { reply: 'golden crust there', tone: 'agree_expand' }]
  script({ write: { isHurting: false, replies }, check: [{ ok: true, why: '' }, { ok: false, why: 'not seen' }], fix: 'nonsense' })
  assert.deepEqual(await generateReply({ originalPost: post, platform: 'x' }), [replies[0]])
})
