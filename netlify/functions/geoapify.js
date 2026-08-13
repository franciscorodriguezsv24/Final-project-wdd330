/**
 * @file Geoapify proxy.
 *
 * Anything shipped to a browser is public, so the API key never leaves the
 * server. The client calls this function; the function injects the key from an
 * environment variable and forwards the request.
 *
 * Supported endpoints:
 *   ?endpoint=autocomplete   → /v1/geocode/autocomplete (JSON)
 *   ?endpoint=staticmap      → /v1/staticmap            (PNG, streamed back)
 *
 * Environment: GEOAPIFY_KEY
 */

const GEOCODE_BASE = 'https://api.geoapify.com/v1/geocode';
const STATICMAP_BASE = 'https://maps.geoapify.com/v1/staticmap';

/** Only these reach the upstream API — an allow-list, not a pass-through. */
const ALLOWED_PARAMS = new Set([
  'text',
  'limit',
  'lang',
  'filter',
  'bias',
  'type',
  'style',
  'width',
  'height',
  'center',
  'zoom',
  'marker',
  'scaleFactor',
]);

export async function handler(event) {
  const key = process.env.GEOAPIFY_KEY;

  if (!key) {
    return json(500, { error: 'GEOAPIFY_KEY is not configured on the server.' });
  }

  const params = event.queryStringParameters ?? {};
  const endpoint = params.endpoint ?? 'autocomplete';

  if (endpoint !== 'autocomplete' && endpoint !== 'staticmap') {
    return json(400, { error: `Unsupported endpoint: ${endpoint}` });
  }

  const upstream = new URL(
    endpoint === 'staticmap' ? STATICMAP_BASE : `${GEOCODE_BASE}/${endpoint}`
  );

  Object.entries(params).forEach(([name, value]) => {
    if (ALLOWED_PARAMS.has(name) && value) upstream.searchParams.set(name, value);
  });
  upstream.searchParams.set('apiKey', key);

  try {
    const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });

    if (!response.ok) {
      const detail = await response.text();
      console.error('Geoapify upstream error', response.status, detail.slice(0, 300));
      return json(response.status, { error: 'The geocoding service returned an error.' });
    }

    // The static map is a PNG, not JSON, so it is returned base64-encoded and
    // flagged so Netlify streams the bytes back untouched.
    if (endpoint === 'staticmap') {
      const buffer = Buffer.from(await response.arrayBuffer());
      return {
        statusCode: 200,
        headers: {
          'Content-Type': response.headers.get('content-type') ?? 'image/png',
          // Maps for a fixed venue do not change; cache them hard.
          'Cache-Control': 'public, max-age=604800, immutable',
        },
        body: buffer.toString('base64'),
        isBase64Encoded: true,
      };
    }

    return json(200, await response.json(), 'public, max-age=86400');
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    console.error('Geoapify proxy failure', error);
    return json(timedOut ? 504 : 502, {
      error: timedOut
        ? 'The geocoding service timed out.'
        : 'Could not reach the geocoding service.',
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
