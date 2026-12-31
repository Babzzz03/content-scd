const { test } = require('node:test')
const assert = require('node:assert/strict')
const email = require('../email.service')
const { alertOwner, clean } = require('../alert.service')

test('one fault is one email an hour, whatever numbers are in it', async () => {
  const real = { isConfigured: email.isConfigured, sendEmail: email.sendEmail }
  const sent = []
  Object.assign(email, { isConfigured: () => true, sendEmail: async (mail) => { sent.push(mail) } })
  process.env.ALERT_EMAIL = 'owner@example.com'
  try {
    const now = Date.now()
    await alertOwner('Broken', new Error('timeout after 501 ms'), now)
    await alertOwner('Broken', new Error('timeout after 733 ms'), now + 1000)
    assert.equal(sent.length, 1)
    await alertOwner('Broken', new Error('timeout after 9 ms'), now + 61 * 60_000)
    assert.equal(sent.length, 2)
    for (let i = 0; i < 40; i++) await alertOwner(`Fault ${'x'.repeat(i)}`, 'a', now + 62 * 60_000)
    assert.equal(sent.length, 15)
    email.sendEmail = async () => { throw new Error('down') }
    assert.equal(await alertOwner('Other', 'b', now + 30 * 60 * 60_000), false)
  } finally {
    Object.assign(email, real)
    delete process.env.ALERT_EMAIL
  }
})

test('no password or key reaches an inbox', () => {
  const text = clean('mongodb+srv://bob:pw123@host/db token: abcdef Bearer eyJhbGci xkey-0123456789012345678901234567890123')
  for (const secret of ['pw123', 'abcdef', 'eyJhbGci', '0123456789012']) assert.equal(text.includes(secret), false)
})
