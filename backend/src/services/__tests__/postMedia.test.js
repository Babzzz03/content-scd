const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')

const { cloudinary } = require('../../middleware/upload.middleware')
const Post = require('../../models/Post')
const { clearPostedMedia, deleteFilesOf, fileOf } = require('../postMedia.service')

const DAY = 24 * 60 * 60_000
const at = (name, type = 'image') => `https://res.cloudinary.com/ada/${type}/upload/v1/postflow/uploads/${name}`
const real = { find: Post.find, updateOne: Post.updateOne, exists: Post.exists, destroy: cloudinary.uploader.destroy, upload: cloudinary.uploader.upload, cloud: cloudinary.config().cloud_name }

let log, due, asked, shared
beforeEach(() => {
  log = []; due = []; shared = []
  cloudinary.config({ cloud_name: 'ada' })
  Post.find = (filter) => {
    asked = filter
    const query = { sort: () => query, limit: () => query, select: () => query, lean: async () => due }
    return query
  }
  Post.updateOne = async (filter, { $set }) => { log.push(['save', filter.status, ...Object.entries($set).flat()]) }
  Post.exists = async ({ $or }) => shared.includes($or[0].mediaUrls)
  cloudinary.uploader.upload = async (url, { public_id: id }) => ({ secure_url: `small/${id}` })
  cloudinary.uploader.destroy = async (id, { resource_type: type }) => { log.push(['delete', type, id]); return { result: 'ok' } }
})
afterEach(() => {
  Object.assign(Post, { find: real.find, updateOne: real.updateOne, exists: real.exists })
  Object.assign(cloudinary.uploader, { destroy: real.destroy, upload: real.upload })
  cloudinary.config({ cloud_name: real.cloud })
})

const posted = (extra) => ({ _id: 'p1', publishedAt: new Date(Date.now() - 8 * DAY), mediaUrls: [at('clip.mp4', 'video')], ...extra })

test('only files of our own uploads are ever recognised', () => {
  assert.deepEqual(fileOf(at('17-clip.mp4', 'video')), { type: 'video', publicId: 'postflow/uploads/17-clip' })
  assert.deepEqual(fileOf(at('17-caf%C3%A9.jpg')), { type: 'image', publicId: 'postflow/uploads/17-café' })
  for (const url of [
    'https://res.cloudinary.com/someone/image/upload/v1/postflow/uploads/a.jpg',
    'https://res.cloudinary.com/ada/image/upload/v1/postflow/logos/a.jpg',
    'https://evil.example/postflow/uploads/a.jpg', '', null,
  ]) assert.equal(fileOf(url), null, String(url))
})

test('only posts that went out more than a week ago are looked at', async () => {
  const now = Date.now()
  await clearPostedMedia(now)
  assert.equal(asked.status, 'published')
  assert.equal(now - asked.publishedAt.$lt, 7 * DAY)
})

test('the small preview is saved before the file is deleted', async () => {
  due = [posted()]
  assert.equal(await clearPostedMedia(), 1)
  assert.deepEqual(log, [
    ['save', 'published', 'previewUrls', ['small/clip']],
    ['delete', 'video', 'postflow/uploads/clip'],
    ['save', 'published', 'mediaUrls', []],
  ])
})

test('a file that another post still uses stays', async () => {
  due = [posted({ mediaUrls: [at('a.jpg'), at('b.jpg')] })]
  shared = [at('a.jpg')]
  await clearPostedMedia()
  assert.deepEqual(log.filter(([what]) => what === 'delete'), [['delete', 'image', 'postflow/uploads/b']])
})

test('without a preview the file waits, but not forever, and never holds up the others', async () => {
  cloudinary.uploader.upload = async () => { throw new Error('no internet') }
  due = [posted(), posted({ _id: 'p2', publishedAt: new Date(Date.now() - 15 * DAY), mediaUrls: [at('old.jpg')] })]
  assert.equal(await clearPostedMedia(), 1)
  assert.deepEqual(log.filter(([what]) => what === 'delete'), [['delete', 'image', 'postflow/uploads/old']])
})

test('a file that could not be deleted is tried again next time', async () => {
  cloudinary.uploader.destroy = async () => ({ result: 'error' })
  due = [posted()]
  assert.equal(await clearPostedMedia(), 0)
  assert.equal(log.some((entry) => entry.includes('mediaUrls')), false)
})

test('deleting a post takes its small previews along', async () => {
  await deleteFilesOf({ _id: 'p1', mediaUrls: [], previewUrls: ['https://res.cloudinary.com/ada/image/upload/v1/postflow/previews/clip.jpg'] })
  assert.deepEqual(log, [['delete', 'image', 'postflow/previews/clip']])
})
