const test = require('node:test')
const assert = require('node:assert/strict')

const { findLogos, findColors, findDesign, parseColor, FLYER_LOOKS, FLYER_FONTS } = require('../brandLook.service')

const BASE = new URL('https://shop.ng/')

test('the site logo is found, and partner or card logos are not', () => {
  const html = `
    <img class="partner-logo" src="/partners/bank.png"><img alt="Visa logo" src="/visa.png"><img src="/widgets/Google/logo.svg">
    <img alt="Logo" src="/_next/image?url=%2Fassets%2Flogo.png&amp;w=96&amp;q=75">
    <link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/icon-512.png" sizes="512x512">
    <link rel="apple-touch-icon" href="/apple.png">`
  assert.deepEqual(findLogos(html, BASE), ['https://shop.ng/assets/logo.png', 'https://shop.ng/icon-512.png', 'https://shop.ng/apple.png'])
})

test('a logo published for search engines comes first', () => {
  const html = '<img alt="logo" src="/a.png"><script type="application/ld+json">{"@type":"Organization","logo":{"url":"https://cdn.shop.ng/real.png"}}</script>'
  assert.equal(findLogos(html, BASE)[0], 'https://cdn.shop.ng/real.png')
})

test('colours are read in every common notation', () => {
  assert.equal(parseColor('#2563EB'), '#2563eb')
  assert.equal(parseColor('#f00'), '#ff0000')
  assert.equal(parseColor('rgb(37, 99, 235)'), '#2563eb')
  assert.equal(parseColor('hsl(0, 100%, 50%)'), '#ff0000')
  assert.equal(parseColor('221.2 83.2% 53.3%'), '#2563eb')
  assert.equal(parseColor('var(--x)'), null)
})

test('named brand colours win, and greys or near repeats are dropped', () => {
  const css = ':root{--accent:#f59e0b;--primary:221.2 83.2% 53.3%;--border:#e5e7eb}a{color:#111111}b{color:#2563eb}c{color:#16a34a}d{color:#16a34a}'
  assert.deepEqual(findColors(css, '#0b1220'), { main: '#2563eb', colors: ['#2563eb', '#f59e0b', '#16a34a'] })
})

test('a common colour is only offered, and website builder colours are left out', () => {
  assert.deepEqual(findColors('a{color:#d20000}b{color:#3898ec}c{color:#00d084}'), { main: null, colors: ['#d20000'] })
})

// ─── Design style ─────────────────────────────────────────────────────────────

test('a site made of frosted glass, neumorphic shapes or serif headings is recognised', () => {
  const glass = 'nav{backdrop-filter:blur(12px)}.a{backdrop-filter:blur(8px)}.b{backdrop-filter:blur(20px)}'
  const soft = '.a{box-shadow:8px 8px 16px #c8ccd4,-8px -8px 16px #ffffff}.b{box-shadow:4px 4px 9px #c8ccd4, -4px -4px 9px rgba(255,255,255,.9)}'
  const elegant = 'h1,h2{color:#111;font-family:"Playfair Display",serif}'
  const tech = 'body{background:#0a0a0a}h1{font-family:"JetBrains Mono",monospace}'
  assert.equal(findDesign('', glass).look, 'glass')
  assert.equal(findDesign('', soft).look, 'soft')
  assert.deepEqual(findDesign('', elegant), { look: 'elegant', font: 'display' })
  assert.deepEqual(findDesign('', tech), { look: 'tech', font: 'mono' })
})

test('an ordinary site gives no look, so the kind of business can decide', () => {
  assert.deepEqual(findDesign('', '.nav{backdrop-filter:blur(4px)}.btn{border-radius:6px}'), { look: '', font: '' })
})

test('the font comes from Google Fonts when the stylesheet is silent, and icon fonts are skipped', () => {
  const html = '<link href="https://fonts.googleapis.com/css2?family=Material+Icons&family=Bebas+Neue&display=swap" rel="stylesheet">'
  assert.equal(findDesign(html, '@font-face{font-family:"Font Awesome 5"}').font, 'condensed')
})

// The website cannot import from the server, so nothing else would notice a mismatch
test('the looks and fonts match the ones the website offers', () => {
  const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../../frontend/lib', file), 'utf8')
  const ids = (source, name) => [...source.slice(source.indexOf(`export const ${name}`)).split('\n]')[0].matchAll(/\{ id: "([a-z]+)"/g)].map((m) => m[1])
  assert.deepEqual(ids(read('flyer-style.ts'), 'FLYER_LOOKS').sort(), [...FLYER_LOOKS].sort())
  assert.deepEqual(ids(read('flyer-fonts.ts'), 'FLYER_FONTS').filter((id) => id !== 'default').sort(), [...FLYER_FONTS].sort())
})
