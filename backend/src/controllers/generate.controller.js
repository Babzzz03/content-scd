const deepseek = require('../services/deepseek.service')
const { readWebsite, WebsiteError } = require('../services/brandWebsite.service')
const BrandVoice = require('../models/BrandVoice')
const { ok, badRequest } = require('../utils/apiResponse')
const { isValidPlatform } = require('../utils/helpers')

/** Load brand voice for the requesting user (may be null) */
const getBrandVoice = async (userId) => BrandVoice.findOne({ user: userId })

// ─── Generate post content ────────────────────────────────────────────────────

const generatePost = async (req, res) => {
  const { platform, postType, count = 3, format, tone, tonePicked = true, additionalContext, useBrandVoice = true } = req.body

  if (!isValidPlatform(platform)) return badRequest(res, 'Invalid platform')

  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null
  const topic = req.body.topic?.trim() || ''

  if (!topic && !brandVoice?.brandName && !brandVoice?.industry) {
    return badRequest(res, 'Add a topic, or set up your Brand Voice first')
  }

  // A tone the form merely preselected must not override the brand's own tone
  const shared = { topic, count, brandVoice, tone: tonePicked || !brandVoice ? tone : undefined, additionalContext }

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
      ...shared,
      mediaDescription: req.body.mediaDescription,
      aesthetic: req.body.aesthetic,
    })
  }

  ok(res, { posts, platform, topic })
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
  const { platform, topic, count = 6, useBrandVoice = true } = req.body
  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null

  const ideas = await deepseek.generatePostIdeas({
    platform, topic, count,
    industry: brandVoice?.industry,
    brandVoice,
  })
  ok(res, { ideas })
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
    const brand = await deepseek.generateBrandFromWebsite(site)
    ok(res, { brand, url: site.url, pagesRead: site.pages }, 'Brand voice drafted from website')
  } catch (err) {
    if (err instanceof WebsiteError) return badRequest(res, err.message)
    throw err
  }
}

// ─── Generate marketing strategy ─────────────────────────────────────────────

const generateStrategy = async (req, res) => {
  const {
    businessName, industry, currentSituation, goals, budget, teamSize, platforms,
    useBrandVoice = true, timeline, businessStage, additionalContext,
  } = req.body

  const brandVoice = useBrandVoice ? await getBrandVoice(req.user._id) : null

  const strategy = await deepseek.generateMarketingStrategy({
    businessName: businessName || brandVoice?.brandName,
    industry: industry || brandVoice?.industry,
    currentSituation,
    goals,
    budget,
    teamSize,
    platforms,
    timeline,
    businessStage,
    additionalContext,
    brandVoice,
  })
  ok(res, { strategy })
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

module.exports = { generatePost, generateIdeas, generatePostIdeas, generateBrandVoice, generateBrandVoiceFromWebsite, generateStrategy, generateReply, generateEngagements }
