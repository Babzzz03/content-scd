const { isValidObjectId } = require('mongoose')
const BrandVoice = require('../models/BrandVoice')
const { cloudinary } = require('../middleware/upload.middleware')
const { FLYER_LOOKS, FLYER_FONTS } = require('../services/brandLook.service')
const logger = require('../utils/logger')
const { ok, badRequest, notFound, error } = require('../utils/apiResponse')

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

const MAX_VOICES = 50

/** The voice in use, and a short list of all of them to switch between. */
const overview = async (user) => {
  const [brandVoice, brandVoices] = await Promise.all([
    BrandVoice.activeFor(user),
    BrandVoice.find({ user }).select('brandName industry logoUrl brandColor').sort({ createdAt: 1 }).lean(),
  ])
  return { brandVoice, brandVoices }
}

/** create() does not understand "voiceProfile.x" keys the way an update does. */
const nested = (update) => Object.entries(update).reduce((all, [key, value]) => {
  const [parent, child] = key.split('.')
  return child ? { ...all, [parent]: { ...all[parent], [child]: value } } : { ...all, [key]: value }
}, {})

const findOwn = (req, id) => (isValidObjectId(id) ? BrandVoice.findOne({ _id: id, user: req.user._id }) : null)

const getBrandVoice = async (req, res) => ok(res, await overview(req.user._id))

const switchBrandVoice = async (req, res) => {
  const doc = await findOwn(req, req.params.id)
  if (!doc) return notFound(res, 'That brand voice no longer exists')
  doc.activeAt = new Date()
  await doc.save()
  ok(res, await overview(req.user._id), 'Brand voice switched')
}

/** Saves the voice with the given id, or a new one when isNew is set. A new one is switched to at once. */
const saveBrandVoice = async (req, res) => {
  const { id, isNew } = req.body
  const before = isNew ? null : await (id ? findOwn(req, id) : BrandVoice.activeFor(req.user._id))
  // Saving it as a new one instead would bring back a voice deleted in another tab
  if (id && !before) return notFound(res, 'That brand voice no longer exists')
  if (isNew && !req.body.brandName?.trim()) return badRequest(res, 'Give this brand a name, so you can find it when you switch')
  if (isNew && await BrandVoice.countDocuments({ user: req.user._id }) >= MAX_VOICES) return badRequest(res, `You can keep up to ${MAX_VOICES} brand voices`)

  const fields = ['websiteUrl', 'brandName', 'industry', 'tagline', 'targetAudience', 'brandValues', 'toneKeywords', 'competitorBrands', 'sampleContent', 'styleNotes']
  const update = {}
  fields.forEach((f) => { if (req.body[f] !== undefined) update[f] = req.body[f] })
  // The AI profile is editable too. Set each part separately so saving one does
  // not wipe the others.
  const profileFields = ['personalityAdjectives', 'languageToUse', 'languageToAvoid', 'contentPillars', 'emojiGuideline', 'hashtagStrategy', 'platformNotes', 'toneGuidelines', 'signaturePhrases']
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

  const doc = before
    ? await BrandVoice.findOneAndUpdate({ _id: before._id }, { $set: update }, { new: true })
    : await BrandVoice.create({ user: req.user._id, activeAt: new Date(), ...nested(update) })
  if (!doc) return notFound(res, 'That brand voice no longer exists')
  if (before?.logoPublicId && before.logoPublicId !== doc.logoPublicId) removeLogo(before.logoPublicId)
  ok(res, { brandVoice: doc }, 'Brand voice saved')
}

const deleteBrandVoice = async (req, res) => {
  const doc = await findOwn(req, req.params.id)
  if (!doc) return notFound(res, 'That brand voice no longer exists')
  await doc.deleteOne()
  if (doc.logoPublicId) removeLogo(doc.logoPublicId)
  ok(res, await overview(req.user._id), 'Brand voice deleted')
}

module.exports = { getBrandVoice, switchBrandVoice, saveBrandVoice, deleteBrandVoice }
