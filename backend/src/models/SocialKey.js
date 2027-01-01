const mongoose = require('mongoose')

/**
 * One key of the posting provider, with the customers that post through it.
 *
 * The customers are kept here and not counted from the users, so taking a place
 * is one step in the database and two payments at once cannot share the last one.
 */
const socialKeySchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 60 },

    // Encrypted like the cookies, and never sent to a browser. People tell keys
    // apart by the last characters
    encryptedKey: { type: String, required: true, select: false },
    keyHash: { type: String, required: true, unique: true, select: false },
    hint: { type: String, required: true },

    /** Who pays at the provider. Keys with the same payer share one limit */
    billingId: { type: String, default: null },

    /** Connected accounts this key may hold. Above the free ones, the provider charges for each */
    capacity: { type: Number, default: 2, min: 2, max: 100000 },
    /** Takes no new customers. Those it has go on as usual */
    isPaused: { type: Boolean, default: false },

    customers: [{
      _id: false,
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      /** Put here by hand, so the end of a plan does not take it away */
      isPinned: { type: Boolean, default: false },
      since: { type: Date, default: () => new Date() },
    }],

    // What the provider said last
    connected: { type: Number, default: null },
    problem: { type: String, default: null },
    checkedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

socialKeySchema.index({ billingId: 1 }, { unique: true, partialFilterExpression: { billingId: { $type: 'string' } } })
socialKeySchema.index({ 'customers.user': 1 })

module.exports = mongoose.model('SocialKey', socialKeySchema)
