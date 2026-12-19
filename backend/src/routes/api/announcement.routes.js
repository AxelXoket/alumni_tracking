const access = require('../../middleware/access');
const { Router } = require('express');
const announcements = require('../../controllers/api/announcement.controller');

const router = Router();

router.get('/', announcements.index);
router.post('/', access.signedIn, access.notice, announcements.store);
router.get('/:id', announcements.show);
router.put('/:id', access.signedIn, access.notice, announcements.replace);
router.patch('/:id', access.signedIn, access.notice, announcements.update);
router.delete('/:id', access.signedIn, access.notice, announcements.destroy);

module.exports = router;
