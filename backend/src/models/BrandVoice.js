const mongoose = require('mongoose')
const logger = require('../utils/logger')

const brandVoiceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    /** When the user last switched to this voice. The latest one is the voice in use */
    activeAt: { type: Date, default: null },

    // Raw inputs from the user
    websiteUrl: { type: String, trim: true },
    brandName: { type: String, trim: true },
    industry: { type: String, trim: true },
    tagline: { type: String, trim: true },
    targetAudience: { type: String, trim: true },
    brandValues: { type: String, trim: true },
    toneKeywords: [String],         // e.g. ['bold', 'inspirational', 'concise']
    competitorBrands: [String],
    sampleContent: { type: String, trim: true },  // user-pasted example posts
    styleNotes: { type: String, trim: true },

    // How flyers look
    logoUrl: { type: String, trim: true },
    logoPublicId: { type: String },
    brandColor: { type: String },   // #rrggbb
    flyerLook: { type: String },    // one of FLYER_LOOKS, or empty to match each post by mood
    flyerPin: { type: String },     // id of the one template every flyer uses, or empty to vary within the look
    flyerFont: { type: String },    // one of FLYER_FONTS, or empty for each style's own font

    // AI-generated brand voice profile
    voiceProfile: {
      taglineSuggestion: { type: String },
      aboutBrandSummary: { type: String },
      targetAudienceSummary: { type: String },
      recommendedToneKeywords: [String],
      keyMessages: [String],
      styleNotes: { type: String },
      personalityAdjectives: [String],
      toneGuidelines: { type: String },
      languageToUse: [String],
      languageToAvoid: [String],
      contentPillars: [String],
      emojiGuideline: { type: String },
      hashtagStrategy: { type: String },
      signaturePhrases: [String],
      platformNotes: {
        x: { type: String },
        linkedin: { type: String },
        instagram: { type: String },
      },
    },

    isGenerated: { type: Boolean, default: false },
  },
  { timestamps: true }
)

brandVoiceSchema.index({ user: 1, activeAt: -1 })

/** The voice the user has switched to. Null when they have none. */
brandVoiceSchema.statics.activeFor = function (user) {
  return this.findOne({ user }).sort({ activeAt: -1, createdAt: 1 })
}

/**
 * The voice for work that was set up earlier, such as a lead campaign. The user may
 * have switched since, and that work must not start speaking for another business.
 * A deleted voice gives null for the same reason. Work from before there could be
 * several voices has no id, and belongs to the first one.
 */
brandVoiceSchema.statics.forWork = function (user, id) {
  return id ? this.findOne({ _id: id, user }) : this.findOne({ user }).sort({ createdAt: 1 })
}

/**
 * There used to be one voice per user, kept that way by a unique index. Mongoose
 * never drops an index, so until this runs every second voice is refused.
 */
brandVoiceSchema.statics.dropOldIndex = async function () {
  try {
    await this.collection.dropIndex('user_1')
    logger.info('BrandVoice: old one-per-user index dropped')
  } catch (err) {
    const isGone = err.codeName === 'IndexNotFound' || err.codeName === 'NamespaceNotFound'
    if (!isGone) logger.error('BrandVoice: old index not dropped, a second voice cannot be saved', { code: err.code, err: err.message })
  }
}

module.exports = mongoose.model('BrandVoice', brandVoiceSchema)
