const mongoose = require('mongoose')

/**
 * One sitting of the lead robot in the customer's own browser.
 *
 * The extension only ever does the single step it is given and reports back, so
 * everything about the run is kept here. Closing the window loses nothing.
 */
const leadRunSchema = new mongoose.Schema(
  {
    user:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    account:  { type: mongoose.Schema.Types.ObjectId, ref: 'PlatformAccount', required: true, index: true },
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: 'LeadCampaign', required: true },
    kind:     { type: String, enum: ['find', 'send', 'replies'], required: true },

    /** The extension is not logged in. It proves itself with a code only it has */
    codeHash: { type: String, required: true, unique: true },
    status:   { type: String, enum: ['running', 'done', 'stopped'], default: 'running' },
    /** What the customer reads while it works, and why it ended */
    message:  { type: String, default: '' },
    isProblem: { type: Boolean, default: false },

    /** Goes up with every answer, so the same answer never counts twice */
    step:     { type: Number, default: 0 },
    /** The step given out last: { do, ... } plus our own notes under "note" */
    pending:  { type: mongoose.Schema.Types.Mixed, default: null },
    plan:     { type: mongoose.Schema.Types.Mixed, default: {} },
    lead:     { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', default: null },

    checked:  { type: Number, default: 0 },
    found:    { type: Number, default: 0 },
    sent:     { type: Number, default: 0 },
    /** Answers in a row without any data. Instagram has changed, or is refusing us */
    misses:   { type: Number, default: 0 },
    /** First messages in a row that were not sent, because there was a conversation already */
    talked:   { type: Number, default: 0 },
    lastStepAt: { type: Date, default: () => new Date() },
  },
  // Without this, Mongoose drops empty lists out of plan
  { timestamps: true, minimize: false }
)

// Old runs are of no use to anybody
leadRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 14 * 24 * 60 * 60 })

module.exports = mongoose.model('LeadRun', leadRunSchema)
