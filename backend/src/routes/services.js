const { Router } = require('express');
const router = Router();

router.get('/status', (req, res) => {
  const { weather, media, mail } = req.app.locals;
  const { provider, history } = mail.summary();
  res.json({ weather: weather.summary(), media: media.summary(),
    mail: { provider, status: history[0]?.status || (provider === 'disabled' ? 'unavailable' : 'unchecked') } });
});
router.get('/campus-weather', async (req, res) => res.json(await req.app.locals.weather.read()));
router.get('/media-status', (req, res) => res.json(req.app.locals.media.summary()));

module.exports = router;
