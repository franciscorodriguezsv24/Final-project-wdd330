/**
 * @file Local development fallback for API keys.
 *
 * Copy this file to `js/config/env.js` (which is git-ignored) and paste your
 * own keys in. It is only read when the Netlify proxy functions are not
 * reachable — for example when you open the site with a plain static server
 * instead of `netlify dev`.
 *
 * NEVER commit js/config/env.js. In production the keys live in Netlify
 * environment variables and are injected by netlify/functions/*.js, so no
 * secret is ever shipped to the browser.
 */
export const LOCAL_KEYS = {
  geoapify: '',
  openweather: '',
};
