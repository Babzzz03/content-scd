const mongoose = require('mongoose')

const postSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    platform: { type: String, enum: ['x', 'linkedin', 'instagram'], required: true },
    platformAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'PlatformAccount' },

    // ── Content ────────────────────────────────────────────────────────────
    content: { type: String, required: true, maxlength: 5000 },
    hashtags: [String],
    mediaUrls: [String],          // full Cloudinary HTTPS URLs
    // Small pictures that stay when the files above are deleted, see postMedia.service.js
    previewUrls: [String],
    postType: {
      type: String,
      enum: ['standard', 'single', 'thread', 'reply', 'carousel', 'story', 'article', 'reel', 'text', 'image'],
      default: 'standard',
    },
    threadParts: [String],        // for X threads — each element is one tweet

    // ── Scheduling ─────────────────────────────────────────────────────────
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'publishing', 'published', 'failed'],
      default: 'draft',
    },
    scheduledAt: { type: Date, index: true },
    publishedAt: { type: Date },

    // ── AI generation metadata ─────────────────────────────────────────────
    generatedBy: { type: String, enum: ['deepseek', 'user', 'mixed'], default: 'user' },
    generationPrompt: { type: String, select: false },  // store for debugging

    // ── Automation result ─────────────────────────────────────────────────
    automationAttempts: { type: Number, default: 0 },
    automationError: { type: String, default: null },
    // Set just before the platform's "Post" button is pressed. From then on the
    // post may be live even if we never saw it confirmed, so it is never retried
    // without the user checking first.
    submittedAt: { type: Date, default: null },
    // Direct posts only. The key makes asking twice safe, see social.service.js.
    // A "scheduled" post with a key is already with the provider
    publishKey: { type: String, default: null },
    /** The time the provider was given. Empty when the post was sent at once */
    queuedFor: { type: Date, default: null },
    claimedAt: { type: Date, default: null },
    externalPostId: { type: String, default: null },
    // Waiting in the platform's own scheduler, put there by the browser
    // extension. While this is set we never send it, see handover.service.js
    handover: { type: String, enum: [null, 'held', 'unclear'], default: null },
    handoverAt: { type: Date, default: null },
    postUrl: { type: String, default: null },
    platformPostId: { type: String, default: null },  // ID returned by the platform

    // ── Engagement (updated by a separate analytics sync) ─────────────────
    engagement: {
      likes: { type: Number, default: 0 },
      comments: { type: Number, default: 0 },
      shares: { type: Number, default: 0 },
      reach: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
)

// Index for efficient scheduler queries
postSchema.index({ status: 1, scheduledAt: 1 })

module.exports = mongoose.model('Post', postSchema)
