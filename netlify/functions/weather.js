/**
 * @file OpenWeatherMap proxy.
 *
 * Injects the API key server-side so it is never shipped to the browser.
 * Forwards to the 5 day / 3 hour forecast endpoint.
 *
 * Environment: OPENWEATHER_KEY
 */

const FORECAST_URL = 'https://api.openweathermap.org/data/2.5/forecast';

export async function handler(event) {
  const key = process.env.OPENWEATHER_KEY;

  if (!key) {
    return json(500, { error: 'OPENWEATHER_KEY is not configured on the server.' });
  }

  const { lat, lon, units = 'metric', lang } = event.queryStringParameters ?? {};

  // Validate before spending a request: a bad coordinate is a client bug, and
  // burning free-tier quota on it helps nobody.
  const latitude = Number(lat);
  const longitude = Number(lon);

  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return json(400, { error: 'A valid "lat" between -90 and 90 is required.' });
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return json(400, { error: 'A valid "lon" between -180 and 180 is required.' });
  }

  const upstream = new URL(FORECAST_URL);
  upstream.searchParams.set('lat', String(latitude));
  upstream.searchParams.set('lon', String(longitude));
  upstream.searchParams.set('units', units === 'imperial' ? 'imperial' : 'metric');
  if (lang) upstream.searchParams.set('lang', lang);
  upstream.searchParams.set('appid', key);

  try {
    const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });

    if (!response.ok) {
      const detail = await response.text();
      console.error('OpenWeatherMap upstream error', response.status, detail.slice(0, 300));
      return json(response.status, { error: 'The weather service returned an error.' });
    }

    // One hour matches the TTL the client uses, so the two layers agree on how
    // stale a forecast is allowed to get.
    return json(200, await response.json(), 'public, max-age=3600');
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    console.error('Weather proxy failure', error);
    return json(timedOut ? 504 : 502, {
      error: timedOut ? 'The weather service timed out.' : 'Could not reach the weather service.',
    });
  }
}

/**
 * @param {number} statusCode
 * @param {unknown} body
 * @param {string} [cacheControl]
 */
function json(statusCode, body, cacheControl = 'no-store') {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
    body: JSON.stringify(body),
  };
}
