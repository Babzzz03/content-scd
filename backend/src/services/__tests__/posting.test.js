// The automation layer creates its AI client on load
process.env.OPENAI_API_KEY ||= 'test'
process.env.DEEPSEEK_API_KEY ||= 'test'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const http = require('http')

const { resolveMediaUrls } = require('../posting.service')

/** Serve each request with the next handler, repeating the last one. */
const serve = async (t, ...handlers) => {
  let hits = 0
  const server = http.createServer((req, res) => handlers[Math.min(hits++, handlers.length - 1)](req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { url: `http://127.0.0.1:${server.address().port}/flyer.png`, hits: () => hits }
}

const drop = (req) => req.socket.destroy()
const picture = (req, res) => res.end('picture')

test('a dropped connection is tried again', async (t) => {
  const { url, hits } = await serve(t, drop, picture)
  const { localPaths, cleanup } = await resolveMediaUrls([url, '/already/local.png'], { retryDelay: 1 })
  assert.equal(fs.readFileSync(localPaths[0], 'utf8'), 'picture')
  assert.equal(localPaths[1], '/already/local.png')
  assert.equal(hits(), 2)
  cleanup()
  assert.equal(fs.existsSync(localPaths[0]), false)
})

test('an error page is never used as the picture', async (t) => {
  const { url, hits } = await serve(t, (req, res) => { res.statusCode = 404; res.end('not found') })
  await assert.rejects(resolveMediaUrls([url], { retryDelay: 1 }), /Could not download.*404/)
  assert.equal(hits(), 3)
})
