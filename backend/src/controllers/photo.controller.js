const { searchPhotos, getPhoto, removeBackground, PhotoError } = require('../services/photo.service')
const { ok, error } = require('../utils/apiResponse')

/** Turn a PhotoError into a clear answer and leave anything else to the error handler. */
const reply = (load) => async (req, res) => {
  try {
    ok(res, await load(req))
  } catch (err) {
    if (err instanceof PhotoError) return error(res, err.message, err.status)
    throw err
  }
}

const search = reply((req) => searchPhotos(req.query.q, Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 20)))
const download = reply((req) => getPhoto(req.params.id))
const cutout = reply((req) => removeBackground(req.body.dataUrl))

module.exports = { search, download, cutout }
