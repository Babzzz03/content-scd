const isVideo = (file) => /\.(mp4|mov|m4v|webm)$/i.test(file)

/** Videos upload for minutes where photos take seconds. */
const VIDEO_WAIT_MS = 5 * 60 * 1000

module.exports = { isVideo, VIDEO_WAIT_MS }
