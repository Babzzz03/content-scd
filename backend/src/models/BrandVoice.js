const mongoose = require('mongoose')

const brandVoiceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },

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

module.exports = mongoose.model('BrandVoice', brandVoiceSchema)
