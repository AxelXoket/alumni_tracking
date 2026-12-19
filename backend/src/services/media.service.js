const { createHash } = require('node:crypto');
const HttpError = require('../lib/http-error');

function createMedia(env = {}, { request = fetch, now = Date.now } = {}) {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = env;
  const hosts = new Set((env.AVATAR_SOURCE_HOSTS || '').toLowerCase().split(',').map((name) => name.trim())
    .filter((name) => /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(name)));
  const ready = Boolean(cloud && /^[a-z0-9_-]+$/i.test(cloud) && key && secret && hosts.size);
  const prefix = ready ? 'https://res.cloudinary.com/' + cloud + '/image/upload/' : null;
  let status = ready ? 'unchecked' : 'disabled';

  function image(url) {
    if (!prefix || typeof url !== 'string' || !url.startsWith(prefix) || url.length > 500) return null;
    const path = url.slice(prefix.length);
    return /^(?:v\d+\/)?[a-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(path) ? url : null;
  }

  async function upload(value) {
    if (!ready) throw new HttpError(503, 'Profile images are unavailable');
    const url = typeof value === 'string' && value.length <= 500 && URL.canParse(value) ? new URL(value) : null;
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
        !hosts.has(url.hostname) || url.hash || url.search || !/\.(png|jpe?g|webp)$/i.test(url.pathname)) {
      throw HttpError.badRequest('Use a trusted HTTPS image address');
    }
    const timestamp = String(Math.floor(now() / 1000));
    const signature = createHash('sha256').update('timestamp=' + timestamp + secret).digest('hex');
    const body = new FormData();
    for (const [name, field] of Object.entries({ timestamp, signature, file: url.href, api_key: key })) {
      body.set(name, field);
    }
    try {
      const result = await request('https://api.cloudinary.com/v1_1/' + cloud + '/image/upload', {
        method: 'POST', body, signal: AbortSignal.timeout(8000), redirect: 'error',
      });
      const data = result.ok && await result.json();
      const avatar = data.resource_type === 'image' && image(data.secure_url);
      if (!avatar) throw Error('Invalid upload response');
      status = 'available';
      return avatar;
    } catch {
      status = 'unavailable';
      throw new HttpError(502, 'Image upload failed. Your profile is unchanged.');
    }
  }

  return { prefix, image, upload, summary: () => ({
    provider: ready ? 'Cloudinary' : 'initials', status, enabled: ready,
  }), sources: ready ? [...hosts] : [] };
}

module.exports = { createMedia };
