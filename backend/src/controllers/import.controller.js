const { importPost, ImportError } = require('../services/xImport.service')
const { ok, error } = require('../utils/apiResponse')

const fromX = async (req, res) => {
  try {
    ok(res, { post: await importPost(req.body.url) })
  } catch (err) {
    if (err instanceof ImportError) return error(res, err.message, err.status)
    throw err
  }
}

module.exports = { fromX }
