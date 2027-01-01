/**
 * Makes an existing account a super admin, or an ordinary customer again.
 *
 *   npm run make-admin -- someone@example.com
 *   npm run make-admin -- someone@example.com --remove
 *
 * Only from here, on purpose: whoever can run this has the database anyway, and no
 * request to the server can ever give somebody this.
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') })
const mongoose = require('mongoose')
const User = require('../src/models/User')

const [address, flag] = process.argv.slice(2)

;(async () => {
  if (!address) throw new Error('Give the email address of the account')
  await mongoose.connect(process.env.MONGODB_URI)
  const role = flag === '--remove' ? 'user' : 'superadmin'
  const user = await User.findOneAndUpdate({ email: address.toLowerCase() }, { role }, { new: true })
  if (!user) throw new Error(`There is no account with the address ${address}. Sign up first.`)
  console.log(`${user.email} is now ${role === 'superadmin' ? 'a super admin. Open /admin on the website.' : 'an ordinary customer.'}`)
})()
  .catch((err) => { console.error(err.message); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
