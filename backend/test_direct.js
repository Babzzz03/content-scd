/**
 * Checks a customer's official connections against the real provider.
 * Saves a draft at most. Nothing here can publish.
 *
 *   node test_direct.js accounts --email=you@example.com
 *   node test_direct.js draft    --email=you@example.com --platform=instagram [--image=https://...]
 */
require('dotenv').config()
const crypto = require('crypto')
const mongoose = require('mongoose')
const User = require('./src/models/User')
const PlatformAccount = require('./src/models/PlatformAccount')
const provider = require('./src/services/zernio.service')

const [stage, ...rest] = process.argv.slice(2)
const args = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split(/=(.*)/s)))

const run = async () => {
  if (!['accounts', 'draft'].includes(stage) || !args.email) throw new Error('Usage: node test_direct.js accounts|draft --email=...')
  await mongoose.connect(process.env.MONGODB_URI)
  const user = await User.findOne({ email: args.email.toLowerCase() })
  if (!user?.socialProfileId) throw new Error('This user has not connected anything yet. Use Settings first.')

  const accounts = await provider.listAccounts(user.socialProfileId)
  accounts.forEach((a) => console.log(`${a.platform}  @${a.username}  ${a.isWorking ? 'working' : 'needs reconnecting'}`))
  if (stage === 'accounts') return console.log(`${accounts.length} account(s)`)

  const row = await PlatformAccount.findOne({
    user: user._id, platform: args.platform, isActive: true, externalAccountId: { $ne: null },
  })
  if (!row || !accounts.some((a) => a.id === row.externalAccountId)) throw new Error(`No connected ${args.platform} account`)
  const id = await provider.createPost({
    key: crypto.randomUUID(),
    accountId: row.externalAccountId,
    platform: args.platform,
    text: 'PostFlow test draft. This is not published.',
    mediaUrls: args.image ? [args.image] : [],
    isDraft: true,
  })
  console.log(`Draft saved (${id}). Nothing was published.`)
}

run()
  .catch((err) => {
    console.error(err.code || '', err.message)
    process.exitCode = 1
  })
  .finally(() => mongoose.disconnect())
