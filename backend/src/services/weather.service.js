const endpoint = 'https://api.open-meteo.com/v1/forecast';
const descriptions = [
  [[0], 'Clear'], [[1, 2], 'Partly cloudy'], [[3], 'Overcast'], [[45, 48], 'Fog'],
  [[51, 53, 55, 56, 57], 'Drizzle'], [[61, 63, 65, 66, 67, 80, 81, 82], 'Rain'],
  [[71, 73, 75, 77, 85, 86], 'Snow'], [[95, 96, 99], 'Thunderstorms'],
];

function observation(current) {
  const { time, temperature_2m: temperature, wind_speed_10m: wind, weather_code: code } = current;
  const description = descriptions.find(([codes]) => codes.includes(code))?.[1];
  if (!description || !Number.isFinite(temperature) || !Number.isFinite(wind) || wind < 0 ||
      !Number.isInteger(time) || time <= 0) throw Error('Invalid campus observation');
  return { temperature, wind, description, measuredAt: new Date(time * 1000).toISOString() };
}

function createWeather({ enabled = true, now = Date.now, request = fetch } = {}) {
  let last;
  let checked;
  let pending;
  let status = enabled ? 'unchecked' : 'disabled';
  const summary = () => ({ source: 'Open-Meteo', campus: 'Beyazıt', status,
    checkedAt: checked === undefined ? null : new Date(checked).toISOString() });

  async function refresh() {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({ latitude: '41.0122', longitude: '28.9639',
      current: 'temperature_2m,weather_code,wind_speed_10m', timeformat: 'unixtime' });
    try {
      const response = await request(url, { signal: AbortSignal.timeout(2500), redirect: 'error' });
      if (!response.ok) throw Error('Weather unavailable');
      last = observation((await response.json()).current);
      status = 'current';
    } catch {
      status = last ? 'stale' : 'unavailable';
    }
    checked = now();
  }

  async function read() {
    const ttl = status === 'current' ? 600000 : 30000;
    if (enabled && (checked === undefined || now() - checked >= ttl)) {
      pending ??= refresh().finally(() => { pending = null; });
      await pending;
    }
    return { ...summary(), observation: last ? { ...last } : null };
  }

  return { read, summary };
}

module.exports = { createWeather };
