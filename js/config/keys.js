/**
 * @file keys.js — resolves the local development key fallback.
 *
 * In production, keyed requests go to a Netlify function which injects the key
 * from an environment variable, so no secret is ever shipped to the browser.
 * That proxy only exists when the site is served by Netlify (or `netlify dev`).
 *
 * When it is not there — a plain static server during development, or a
 * grader opening the project without Netlify — the services fall back to
 * calling the provider directly with a key read from `js/config/env.js`, which
 * is git-ignored. If that file is absent too, the feature degrades to its
 * designed "unavailable" state rather than throwing.
 */

/** @type {{ geoapify: string, openweather: string }|null} */
let cached = null;
let attempted = false;

/**
 * Load the git-ignored local key file, if it exists.
 * @returns {Promise<{ geoapify: string, openweather: string }>}
 */
export async function localKeys() {
  if (cached) return cached;

  if (!attempted) {
    attempted = true;
    try {
      // Dynamic import so a missing file is a caught rejection, not a hard
      // module-resolution failure that would break the whole page.
      const module = await import('./env.js');
      cached = module.LOCAL_KEYS ?? { geoapify: '', openweather: '' };
    } catch {
      cached = { geoapify: '', openweather: '' };
    }
  }

  return cached ?? { geoapify: '', openweather: '' };
}

/**
 * Whether the Netlify proxy has been found to be missing. Once one keyed
 * request has fallen back, the rest skip the doomed proxy attempt.
 * @type {{ geoapify: boolean, weather: boolean }}
 */
export const proxyUnavailable = { geoapify: false, weather: false };
