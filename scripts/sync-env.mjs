/**
 * Mirror `.env` into `js/config/env.js`.
 *
 * Why this exists: Gather has no build step, so the browser cannot read a
 * `.env` file — there is no bundler to inline it, and `.env` is not valid
 * JavaScript to import. `netlify dev` reads `.env` natively for the serverless
 * functions, but a plain `npm run dev` has no server to inject anything.
 *
 * So `.env` stays the single source of truth you edit, and this script
 * generates the tiny module the browser fallback imports. The generated file is
 * a build artifact: git-ignored, and safe to delete at any time.
 *
 * Runs automatically as part of `npm run dev`.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const ENV_FILE = '.env';
const OUT_FILE = 'js/config/env.js';

/**
 * Minimal dotenv parser — enough for KEY=value, quotes, comments and blanks.
 * Deliberately not a dependency: this project ships zero runtime packages and
 * the format we need is four lines of parsing.
 *
 * @param {string} source
 * @returns {Record<string, string>}
 */
function parseEnv(source) {
  const out = {};

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eq = line.indexOf('=');
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();

    // Strip matching surrounding quotes, then any trailing inline comment on
    // an unquoted value.
    const quoted = /^(['"])(.*)\1$/.exec(value);
    if (quoted) {
      value = quoted[2];
    } else {
      const hash = value.indexOf(' #');
      if (hash !== -1) value = value.slice(0, hash).trim();
    }

    if (key) out[key] = value;
  }

  return out;
}

/** @param {string} value */
const asJsString = (value) => JSON.stringify(value ?? '');

const env = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};

const geoapify = env.GEOAPIFY_KEY ?? '';
const openweather = env.OPENWEATHER_KEY ?? '';

const banner = existsSync(ENV_FILE)
  ? 'Generated from .env — do not edit by hand; edit .env and re-run `npm run dev`.'
  : 'No .env found. Copy .env.example to .env and add your keys, then re-run.';

writeFileSync(
  OUT_FILE,
  `/**
 * @file GENERATED FILE — do not edit.
 *
 * ${banner}
 *
 * Local development only. This is read solely when the Netlify proxy functions
 * are unreachable (a plain static \`npm run dev\`). In production the keys live
 * in Netlify environment variables and are injected server-side, so nothing
 * secret ever reaches the browser.
 *
 * Git-ignored. Safe to delete.
 */
export const LOCAL_KEYS = {
  geoapify: ${asJsString(geoapify)},
  openweather: ${asJsString(openweather)},
};
`
);

const status = (name, value) => `${value ? 'set' : 'empty'}`.padEnd(6) + name;

if (!existsSync(ENV_FILE)) {
  console.log(`sync-env: no ${ENV_FILE} found — wrote ${OUT_FILE} with empty keys.`);
  console.log('          run: cp .env.example .env    then add your keys.');
} else {
  console.log(`sync-env: ${ENV_FILE} -> ${OUT_FILE}`);
  console.log(`          ${status('GEOAPIFY_KEY', geoapify)}`);
  console.log(`          ${status('OPENWEATHER_KEY', openweather)}`);
}
