const deepseek = require('../services/deepseek.service')
const { readWebsite, WebsiteError } = require('../services/brandWebsite.service')
const { readBrandLook } = require('../services/brandLook.service')
const BrandVoice = require('../models/BrandVoice')
const { ok, badRequest } = require('../utils/apiResponse')
const { isValidPlatform } = require('../utils/helpers')

/** Load brand voice for the requesting user (may be null) */
const getBrandVoice = async (userId) => BrandVoice.findOne({ user: userId })

// ─── Generate post content ────────────────────────────────────────────────────

const generatePost = async (req, res) => {
  const { platform, postType, count = 3, format, tone, tonePicked = true, additionalContext, strategyId, useBrandVoice = true } = req.body

  if (!isValidPlatform(platform)) return badRequest(res, 'Invalid platform')

  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null
  const topic = req.body.topic?.trim() || ''

  if (!topic && !brandVoice?.brandName && !brandVoice?.industry) {
    return badRequest(res, 'Add a topic, or set up your Brand Voice first')
  }

  // A tone the form merely preselected must not override the brand's own tone
  const shared = { topic, count, brandVoice, tone: tonePicked || !brandVoice ? tone : undefined, additionalContext, strategyId }

  let posts
  if (platform === 'x') {
    posts = await deepseek.generateXPosts({ ...shared, postType, format })
  } else if (platform === 'linkedin') {
    posts = await deepseek.generateLinkedInPost({
      ...shared, format,
      authorRole: brandVoice?.brandName && `Speaking for ${brandVoice.brandName}`,
      industry: brandVoice?.industry,
    })
  } else {
    posts = await deepseek.generateInstagramCaption({
      ...shared, postType,
      mediaDescription: req.body.mediaDescription,
      aesthetic: req.body.aesthetic,
    })
  }

  ok(res, { posts, platform, topic })
}

// ─── Adapt a post for other platforms ─────────────────────────────────────────

const adaptPost = async (req, res) => {
  const { from, useBrandVoice = true } = req.body
  const text = String(req.body.text || '').trim().slice(0, 6000)
  const targets = [...new Set([req.body.targets].flat())].filter((t) => isValidPlatform(t) && t !== from)

  if (!isValidPlatform(from)) return badRequest(res, 'Invalid platform')
  if (!text) return badRequest(res, 'Write the post first, then share it to other platforms')
  if (!targets.length) return badRequest(res, 'Choose at least one other platform')

  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null
  ok(res, { versions: await deepseek.adaptPost({ text, from, targets, brandVoice }) })
}

// ─── Change a text that is already there ─────────────────────────────────────

const editPost = async (req, res) => {
  const { platform, edit } = req.body
  const text = String(req.body.text || '').trim()
  const instruction = String(req.body.instruction || '').trim().slice(0, 500)
  const isReady = Object.hasOwn(deepseek.EDITS, String(edit))

  if (!isValidPlatform(platform)) return badRequest(res, 'Invalid platform')
  if (!text) return badRequest(res, 'There is no text to change yet')
  if (text.length > 8000) return badRequest(res, 'This text is too long for the AI. Shorten it a little first.')
  if (!isReady && !instruction) return badRequest(res, 'Say what should change')

  // The brand only comes in when it was asked for. This may be a post about something else
  const brandVoice = edit === 'brand' || !isReady ? await getBrandVoice(req.user._id) : null
  if (edit === 'brand' && !brandVoice) return badRequest(res, 'Set up your Brand Voice first')
  ok(res, { text: await deepseek.editPost({ text, edit: isReady ? edit : null, instruction, platform, brandVoice }) })
}

// ─── Generate content ideas ───────────────────────────────────────────────────

const generateIdeas = async (req, res) => {
  const { count = 8, platforms, useBrandVoice = true } = req.body
  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null

  const ideas = await deepseek.generateContentIdeas({
    brandName: brandVoice?.brandName,
    industry: brandVoice?.industry,
    platforms: platforms || ['x', 'instagram'],
    goals: req.body.goals,
    count,
    brandVoice,
  })
  ok(res, { ideas })
}

// ─── Generate post ideas ──────────────────────────────────────────────────────

const generatePostIdeas = async (req, res) => {
  const { platform, topic, tone, postType, useBrandVoice = true } = req.body
  if (!isValidPlatform(platform)) return badRequest(res, 'Invalid platform')
  const count = Math.min(Math.max(Number(req.body.count) || 6, 1), 10)
  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null

  const ideas = await deepseek.generatePostIdeas({
    platform, topic, count, postType,
    tone: typeof tone === 'string' ? tone.slice(0, 30) : undefined,
    industry: brandVoice?.industry,
    brandVoice,
  })
  ok(res, { ideas })
}

// ─── One more slide ───────────────────────────────────────────────────────────

const generateSlide = async (req, res) => {
  const { topic, caption, slides, useBrandVoice = true } = req.body
  if (!String(topic || caption || '').trim()) return badRequest(res, 'Write the post first')
  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null
  ok(res, { slide: await deepseek.generateSlide({ topic: String(topic || '').slice(0, 500), caption, slides: Array.isArray(slides) ? slides : [], brandVoice }) })
}

// ─── Generate brand voice ─────────────────────────────────────────────────────

const generateBrandVoice = async (req, res) => {
  const {
    brandName, industry, tagline, targetAudience, brandValues,
    toneKeywords, competitors, sampleContent, styleNotes,
  } = req.body

  const profile = await deepseek.generateBrandVoiceProfile({
    brandName, industry, tagline, targetAudience, brandValues,
    toneKeywords, competitors, sampleContent, styleNotes,
  })

  const resolvedTagline = profile.taglineSuggestion || tagline || ''
  const resolvedTargetAudience = profile.targetAudienceSummary || targetAudience || ''
  const resolvedBrandValues = Array.isArray(profile.keyMessages) && profile.keyMessages.length > 0
    ? profile.keyMessages.join('\n')
    : (brandValues || '')
  const resolvedToneKeywords = Array.isArray(profile.recommendedToneKeywords) && profile.recommendedToneKeywords.length > 0
    ? profile.recommendedToneKeywords
    : (toneKeywords || [])
  const resolvedSampleContent = profile.aboutBrandSummary || sampleContent || ''
  const resolvedStyleNotes = profile.styleNotes || profile.toneGuidelines || styleNotes || ''

  // Upsert to DB
  const doc = await BrandVoice.findOneAndUpdate(
    { user: req.user._id },
    {
      user: req.user._id,
      brandName,
      industry,
      tagline: resolvedTagline,
      targetAudience: resolvedTargetAudience,
      brandValues: resolvedBrandValues,
      toneKeywords: resolvedToneKeywords,
      competitorBrands: competitors || [],
      sampleContent: resolvedSampleContent,
      styleNotes: resolvedStyleNotes,
      voiceProfile: profile,
      isGenerated: true,
    },
    { upsert: true, new: true }
  )
  ok(res, { brandVoice: doc }, 'Brand voice profile generated')
}

// ─── Brand voice from a website ───────────────────────────────────────────────

/**
 * Returns a draft only. Nothing is saved until the user has checked it, because
 * a wrong guess here would shape every post written afterwards.
 */
const generateBrandVoiceFromWebsite = async (req, res) => {
  try {
    const site = await readWebsite(req.body.url)
    const [brand, look] = await Promise.all([deepseek.generateBrandFromWebsite(site), readBrandLook(site.home)])
    ok(res, { brand, look, url: site.url, pagesRead: site.pages }, 'Brand voice drafted from website')
  } catch (err) {
    if (err instanceof WebsiteError) return badRequest(res, err.message)
    throw err
  }
}

// ─── Generate reply ───────────────────────────────────────────────────────────

const generateReply = async (req, res) => {
  const { originalPost, replyIntent, platform, useBrandVoice = true, topComments = [] } = req.body
  if (!originalPost) return badRequest(res, 'originalPost is required')
  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null
  const replies = await deepseek.generateReply({ originalPost, replyIntent, platform, brandVoice, topComments })
  ok(res, { replies })
}

// ─── Generate engagements ─────────────────────────────────────────────────────

const generateEngagements = async (req, res) => {
  const { platform, topic, tone, engagementType, count = 4, useBrandVoice = true } = req.body
  if (!topic) return badRequest(res, 'topic is required')
  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null
  const engagements = await deepseek.generateEngagements({ platform, topic, tone, engagementType, count, brandVoice })
  ok(res, { engagements })
}

module.exports = { generatePost, adaptPost, editPost, generateIdeas, generatePostIdeas, generateSlide, generateBrandVoice, generateBrandVoiceFromWebsite, generateReply, generateEngagements }
