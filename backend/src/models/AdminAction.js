const mongoose = require('mongoose')

/** Everything a super admin changed. Written once, never edited. */
const adminActionSchema = new mongoose.Schema(
  {
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, required: true },
    /** The customer it was about, if any. The address stays readable when the account is gone */
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    subject: { type: String, default: '' },
    detail: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

adminActionSchema.index({ createdAt: -1 })
adminActionSchema.index({ user: 1, createdAt: -1 })

module.exports = mongoose.model('AdminAction', adminActionSchema)
