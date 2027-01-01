/**
 * Everything that knows Zernio's API is in this file. social.service.js only
 * uses the functions exported here, so moving to another provider means writing
 * one more file with the same exports.
 *
 * Customers are spread over several keys, see socialKeys.service.js, so nothing here
 * reads a key by itself: withKey gives the functions for one.
 *
 * Plain HTTP on purpose: their SDK is 45 MB for the handful of calls used here.
 */
const axios = require('axios')
const crypto = require('crypto')

const BASE = process.env.ZERNIO_BASE_URL || 'https://api.zernio.com/v2'

// ─── From their words to ours ─────────────────────────────────────────────────

const toAccount = (a) => ({
  id: a.id,
  ownerId: a.profileId,
  platform: a.platform,
  username: a.username,
  displayName: a.displayName || a.username,
  picture: a.profilePicture || null,
  isWorking: a.status === 'connected' && !a.needsReconnection,
})

const toMedia = (url) => {
  if (/\/video\/upload\/|\.(mp4|mov)$/i.test(url)) return { type: 'video', url }
  // Instagram takes only JPEG and PNG. Cloudinary converts when asked in the address
  const isPlain = /\.(jpe?g|png)$/i.test(url)
  return { type: 'image', url: isPlain ? url : url.replace('/image/upload/', '/image/upload/f_jpg/') }
}

const toComment = (c) => ({
  id: c.id,
  text: c.message || '',
  author: c.from?.username || c.from?.name || 'Someone',
  isOwner: Boolean(c.from?.isOwner),
  canReply: c.canReply !== false,
  createdAt: c.createdTime,
  replies: (c.replies || []).map(toComment),
})

const withKey = (apiKey) => {
  // ─── Requests ─────────────────────────────────────────────────────────────────

  const call = async (method, path, { body, params, key } = {}) => {
    try {
      const { data } = await axios({
        method,
        url: BASE + path,
        data: body,
        params,
        timeout: 30_000,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(key && { 'Idempotency-Key': key }),
        },
      })
      return data
    } catch (err) {
      const status = err.response?.status
      const info = err.response?.data?.error
      // Only the message is kept from axios, because its error object holds our key.
      // "refused" means they answered and did nothing. A timeout or a 5xx leaves it
      // open whether the request went through.
      throw Object.assign(new Error(info?.message || err.message), {
        code: info?.code || err.code,
        httpStatus: status,
        refused: status >= 400 && status < 500,
        details: info?.details,
      })
    }
  }

  const listAll = async (path, params) => {
    const rows = []
    let cursor
    do {
      const page = await call('get', path, { params: { ...params, limit: 100, ...(cursor && { cursor }) } })
      rows.push(...page.data)
      cursor = page.pagination?.nextCursor
    } while (cursor)
    return rows
  }

  // ─── Customers ────────────────────────────────────────────────────────────────

  /**
   * One profile per customer, found by our own id. The name is that id too: names
   * must be unique, and a customer's name or email is not theirs to hold.
   */
  const ensureProfile = async (externalId) => {
    const find = async () => (await call('get', '/profiles', { params: { externalId } })).data
      .find((p) => p.externalId === externalId)

    let profile = await find()
    if (!profile) {
      try {
        profile = await call('post', '/profiles', { body: { name: externalId, externalId }, key: crypto.randomUUID() })
      } catch (err) {
        // Two clicks at once: the other one just created it
        if (err.httpStatus !== 409) throw err
        profile = await find()
      }
    }
    if (!profile?.id || profile.externalId !== externalId) throw new Error('Zernio returned the wrong profile')
    return profile.id
  }

  // ─── Accounts ─────────────────────────────────────────────────────────────────

  /** Where to send the customer, or null when the account is connected already. */
  const startConnection = async ({ profileId, platform, redirectUrl, reconnectId }) => {
    const connection = await call('post', '/connections', {
      body: {
        platform,
        profileId,
        hostedSelection: true,
        redirectUrl,
        ...(reconnectId && { reconnectAccountId: reconnectId }),
      },
    })
    if (connection.profileId !== profileId) throw new Error('Zernio opened the connection on the wrong profile')
    if (connection.status === 'connected') return null
    if (!/^https:\/\//.test(connection.authUrl || '')) throw new Error(`Zernio gave no sign-in link (${connection.status})`)
    return connection.authUrl
  }

  const listAccounts = async (profileId) => {
    const rows = await listAll('/accounts', { profileId })
    const stray = rows.find((a) => a.profileId !== profileId)
    if (stray) throw new Error('Zernio returned an account of another customer')
    return rows.map(toAccount)
  }

  const getAccount = async (id) => toAccount(await call('get', `/accounts/${encodeURIComponent(id)}`))

  /** Also stops the monthly charge for it. */
  const removeAccount = async (id) => {
    try {
      await call('delete', `/accounts/${encodeURIComponent(id)}`, { key: crypto.randomUUID() })
    } catch (err) {
      if (err.httpStatus !== 404) throw err
    }
  }

  // ─── Posts ────────────────────────────────────────────────────────────────────

  /**
   * Goes out at once, or at the given time without us. Sending the same key again
   * returns the first post instead of making another.
   */
  const createPost = async ({ key, accountId, platform, text, mediaUrls = [], isStory = false, isDraft = false, at = null }) => {
    const post = await call('post', '/posts', {
      key,
      body: {
        content: text,
        mediaItems: mediaUrls.map(toMedia),
        platforms: [{ platform, accountId, ...(isStory && { platformOptions: { contentType: 'story' } }) }],
        ...(isDraft ? { isDraft: true } : at ? { scheduledFor: at.toISOString() } : { publishNow: true }),
      },
    })
    return post.id
  }

  const getPost = async (id) => {
    const post = await call('get', `/posts/${encodeURIComponent(id)}`)
    const target = post.platforms?.[0] || {}
    const states = { published: 'published', failed: 'failed', cancelled: 'failed' }
    return {
      state: states[target.status] || 'waiting',
      // Nothing has been sent to the platform yet, so it can still be stopped
      canCancel: post.status === 'scheduled' && target.status === 'pending',
      publishedAt: target.publishedAt ? new Date(target.publishedAt) : null,
      platformPostId: target.platformPostId || null,
      url: target.platformPostUrl || null,
      // They cancel a waiting post when its account is disconnected
      error: target.error?.message || (target.status === 'cancelled' ? 'account needs to reconnect' : null),
      needsReconnect: target.hold?.reason === 'account_inactive',
    }
  }

  const deletePost = async (id) => {
    try {
      await call('delete', `/posts/${encodeURIComponent(id)}`, { key: crypto.randomUUID() })
    } catch (err) {
      if (err.httpStatus !== 404) throw err
    }
  }

  // ─── Comments on our customers' own posts ─────────────────────────────────────

  /** Read live from the platform, kept by them for up to 10 minutes. The latest 100 are enough here. */
  const listComments = async ({ accountId, postId }) => {
    const { data } = await call('get', '/comments', { params: { accountId, postId, limit: 100 } })
    return data.filter((c) => !c.isHidden).map(toComment)
  }

  /** The same key again returns the first reply instead of answering twice. */
  const replyToComment = async ({ key, commentId, text }) =>
    (await call('post', `/comments/${encodeURIComponent(commentId)}/replies`, { key, body: { text } })).id

  // ─── The key itself ───────────────────────────────────────────────────────────

  /**
   * Who pays for what is connected with this key, and how much that is now. Zernio
   * counts accounts for a whole workspace, so two keys with one billingId share
   * the same places.
   */
  const describe = async () => {
    const [billing, usage] = await Promise.all([call('get', '/billing'), call('get', '/usage')])
    if (!billing.billingAccountId) throw new Error('Zernio did not say who pays for this key')
    return { billingId: billing.billingAccountId, connected: usage.connectedAccounts ?? null, isSuspended: Boolean(billing.status?.suspended) }
  }

  return {
    ensureProfile, startConnection, listAccounts, getAccount, removeAccount,
    createPost, getPost, deletePost, listComments, replyToComment, describe,
  }
}

module.exports = { withKey }
