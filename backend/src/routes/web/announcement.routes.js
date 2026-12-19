const access = require('../../middleware/access');
const { Router } = require('express');
const announcements = require('../../controllers/web/announcement.controller');

const router = Router();

router.get('/', announcements.index);
router.post('/', access.signedIn, access.notice, announcements.create);
router.get('/:id', announcements.show);
router.post('/:id/edit', access.signedIn, access.notice, announcements.update);
router.post('/:id/delete', access.signedIn, access.notice, announcements.destroy);

module.exports = router;
