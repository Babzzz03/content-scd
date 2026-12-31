const { importPost, importWithAccount, sendVideo, ImportError } = require('../services/xImport.service')
const { ok, error } = require('../utils/apiResponse')

/** Turn an ImportError into a clear answer and leave anything else to the error handler. */
const explained = (handle) => async (req, res) => {
  try {
    await handle(req, res)
  } catch (err) {
    if (err instanceof ImportError) return error(res, err.message, err.status)
    throw err
  }
}

const fromX = explained(async (req, res) => {
  const { url, useAccount } = req.body
  ok(res, { post: await (useAccount === true ? importWithAccount(url, req.user._id) : importPost(url)) })
})

const xVideo = explained((req, res) => sendVideo(req.query.url, res))

module.exports = { fromX, xVideo }
