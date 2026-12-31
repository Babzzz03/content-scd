const mongoose = require('mongoose')

/**
 * Lets the browser extension save one cookie for one user, without being logged
 * in itself. Only a hash is stored, and a code is deleted as it is used.
 */
const linkCodeSchema = new mongoose.Schema({
  codeHash:  { type: String, required: true, unique: true },
  user:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  platform:  { type: String, enum: ['x', 'linkedin', 'instagram'], required: true },
  expiresAt: { type: Date, required: true },
})

linkCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

module.exports = mongoose.model('LinkCode', linkCodeSchema)
