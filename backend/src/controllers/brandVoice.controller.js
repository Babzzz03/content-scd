const BrandVoice = require('../models/BrandVoice')
const { cloudinary } = require('../middleware/upload.middleware')
const { FLYER_LOOKS, FLYER_FONTS } = require('../services/brandLook.service')
const logger = require('../utils/logger')
const { ok, badRequest, error } = require('../utils/apiResponse')

// ─── Logo ─────────────────────────────────────────────────────────────────────

const LOGO_DATA_URL = /^data:image\/(png|jpe?g|webp|svg\+xml);base64,[a-z0-9+/=]+$/i
const MAX_LOGO_CHARS = 4 * 1024 * 1024

/** Stored as a PNG, so an SVG cannot carry scripts and every flyer can draw it. */
const uploadLogo = (dataUrl) => cloudinary.uploader.upload(dataUrl, {
  folder: 'postflow/brand',
  format: 'png',
  transformation: [{ width: 600, height: 600, crop: 'limit' }],
})

const removeLogo = (publicId) => {
  cloudinary.uploader.destroy(publicId).catch((err) => logger.warn('Old logo not deleted', { publicId, err: err.message }))
}

// ─── Brand voice ──────────────────────────────────────────────────────────────

const getBrandVoice = async (req, res) => {
  const doc = await BrandVoice.findOne({ user: req.user._id })
  ok(res, { brandVoice: doc || null })
}

const saveBrandVoice = async (req, res) => {
  const fields = ['websiteUrl', 'brandName', 'industry', 'tagline', 'targetAudience', 'brandValues', 'toneKeywords', 'competitorBrands', 'sampleContent', 'styleNotes']
  const update = {}
  fields.forEach((f) => { if (req.body[f] !== undefined) update[f] = req.body[f] })
  // The AI profile is editable too. Set each part separately so saving one does
  // not wipe the others.
  const profileFields = ['personalityAdjectives', 'languageToUse', 'languageToAvoid', 'contentPillars', 'emojiGuideline', 'hashtagStrategy', 'platformNotes']
  profileFields.forEach((f) => {
    if (req.body.voiceProfile?.[f] !== undefined) update[`voiceProfile.${f}`] = req.body.voiceProfile[f]
  })

  const { brandColor, logoUrl } = req.body
  if (brandColor !== undefined) {
    if (brandColor && !/^#[0-9a-f]{6}$/i.test(brandColor)) return badRequest(res, 'Pick a valid brand colour')
    update.brandColor = brandColor.toLowerCase()
  }

  const { flyerLook, flyerFont, flyerPin } = req.body
  // The templates live in the website, which falls back to the look if one is ever removed
  if (flyerPin && !/^flyer-[a-z-]{2,30}$/.test(flyerPin)) return badRequest(res, 'Pick one of the flyer designs')
  if (flyerLook && !FLYER_LOOKS.includes(flyerLook)) return badRequest(res, 'Pick one of the flyer looks')
  if (flyerFont && !FLYER_FONTS.includes(flyerFont)) return badRequest(res, 'Pick one of the flyer fonts')
  if (flyerLook !== undefined) update.flyerLook = flyerLook
  if (flyerFont !== undefined) update.flyerFont = flyerFont
  if (flyerPin !== undefined) update.flyerPin = flyerPin

  // A new logo arrives as image data, and clearing it as an empty string. Any
  // other address is ignored: only our own copy may be stored.
  const before = await BrandVoice.findOne({ user: req.user._id }).select('logoPublicId')
  const isNewLogo = typeof logoUrl === 'string' && logoUrl.startsWith('data:')
  if (isNewLogo) {
    if (logoUrl.length > MAX_LOGO_CHARS || !LOGO_DATA_URL.test(logoUrl)) return badRequest(res, 'Use a PNG, JPG, WebP or SVG logo under 3 MB')
    try {
      const file = await uploadLogo(logoUrl)
      Object.assign(update, { logoUrl: file.secure_url, logoPublicId: file.public_id })
    } catch (err) {
      logger.warn('Logo upload failed', { status: err.http_code, err: err.message })
      return error(res, 'Your logo could not be saved. Try another file, or remove it and save again.', 502)
    }
  } else if (logoUrl === '') {
    Object.assign(update, { logoUrl: '', logoPublicId: '' })
  }

  const doc = await BrandVoice.findOneAndUpdate(
    { user: req.user._id },
    { user: req.user._id, ...update },
    { upsert: true, new: true }
  )
  if (before?.logoPublicId && before.logoPublicId !== doc.logoPublicId) removeLogo(before.logoPublicId)
  ok(res, { brandVoice: doc }, 'Brand voice saved')
}

const deleteBrandVoice = async (req, res) => {
  const doc = await BrandVoice.findOneAndDelete({ user: req.user._id })
  if (doc?.logoPublicId) removeLogo(doc.logoPublicId)
  ok(res, {}, 'Brand voice deleted')
}

module.exports = { getBrandVoice, saveBrandVoice, deleteBrandVoice }
