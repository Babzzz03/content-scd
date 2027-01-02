const router = require('express').Router()

router.use('/auth',         require('./auth.routes'))
router.use('/posts',        require('./post.routes'))
router.use('/comments',        require('./comment.routes'))
router.use('/comment-dms',  require('./commentDm.routes'))
router.use('/generate',     require('./generate.routes'))
router.use('/platforms',    require('./platform.routes'))
router.use('/subscription', require('./subscription.routes'))
router.use('/brand-voice',  require('./brandVoice.routes'))
router.use('/strategies',   require('./strategy.routes'))
router.use('/ideas',        require('./contentIdea.routes'))
router.use('/photos',       require('./photo.routes'))
router.use('/import',       require('./import.routes'))
router.use('/leads',        require('./lead.routes'))
router.use('/whatsapp',     require('./whatsapp.routes'))
router.use('/admin',        require('./admin.routes'))

module.exports = router
