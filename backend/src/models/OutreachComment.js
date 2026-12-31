const mongoose = require('mongoose')

/**
 * A comment left under someone else's post. Written before the comment is sent,
 * and the unique index is what stops the same post being commented on twice,
 * also after a crash or a retry.
 */
const outreachCommentSchema = new mongoose.Schema(
  {
    user:            { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    platformAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'PlatformAccount', required: true },
    platform:        { type: String, required: true },
    postKey:         { type: String, required: true },
    postUrl:         { type: String },
    text:            { type: String },
    /** The comment itself, when the platform told us its address */
    replyUrl:        { type: String, default: null },
    /** False when "post" was pressed but the comment was never seen on the page */
    isConfirmed:     { type: Boolean, default: false },
  },
  { timestamps: true }
)

outreachCommentSchema.index({ user: 1, platform: 1, postKey: 1 }, { unique: true })
outreachCommentSchema.index({ platformAccount: 1, createdAt: -1 })

module.exports = mongoose.model('OutreachComment', outreachCommentSchema)
