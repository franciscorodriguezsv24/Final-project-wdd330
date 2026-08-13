/**
 * @file format.js — numbers, currency, percentages and pluralization.
 * Every one of these goes through Intl rather than string concatenation.
 */

const LOCALE_BY_LANG = { en: 'en-US', es: 'es-SV' };

/** @param {string} lang */
function localeFor(lang) {
  return LOCALE_BY_LANG[lang] ?? 'en-US';
}

/**
 * @param {number} value
 * @param {string} lang
 * @param {string} [currencyCode] ISO 4217 code; El Salvador uses USD
 * @returns {string}
 */
export function currency(value, lang, currencyCode = 'USD') {
  const num = Number(value);
  if (Number.isNaN(num)) return '—';
  return new Intl.NumberFormat(localeFor(lang), {
    style: 'currency',
    currency: currencyCode,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * @param {number} value
 * @param {string} lang
 * @returns {string}
 */
export function number(value, lang) {
  const num = Number(value);
  if (Number.isNaN(num)) return '—';
  return new Intl.NumberFormat(localeFor(lang)).format(num);
}

/**
 * @param {number} ratio 0–1
 * @param {string} lang
 * @param {number} [digits]
 * @returns {string}
 */
export function percent(ratio, lang, digits = 0) {
  const num = Number(ratio);
  if (Number.isNaN(num)) return '—';
  return new Intl.NumberFormat(localeFor(lang), {
    style: 'percent',
    maximumFractionDigits: digits,
  }).format(num);
}

/**
 * Pick the right plural form using Intl.PluralRules, so Spanish and English
 * each get their own category rather than a naive `n === 1` test.
 *
 * @param {number} count
 * @param {string} lang
 * @param {Record<string, string>} forms e.g. { one: 'guest', other: 'guests' }
 * @returns {string}
 */
export function plural(count, lang, forms) {
  const category = new Intl.PluralRules(localeFor(lang)).select(count);
  return forms[category] ?? forms.other ?? '';
}

/**
 * @param {number} celsius
 * @param {'metric'|'imperial'} units
 * @returns {string}
 */
export function temperature(celsius, units = 'metric') {
  if (celsius === null || celsius === undefined || Number.isNaN(Number(celsius))) return '—';
  if (units === 'imperial') return `${Math.round(Number(celsius) * 1.8 + 32)}°F`;
  return `${Math.round(Number(celsius))}°C`;
}

/**
 * @param {number} metresPerSecond
 * @param {'metric'|'imperial'} units
 * @returns {string}
 */
export function windSpeed(metresPerSecond, units = 'metric') {
  const value = Number(metresPerSecond);
  if (Number.isNaN(value)) return '—';
  if (units === 'imperial') return `${Math.round(value * 2.237)} mph`;
  return `${Math.round(value * 3.6)} km/h`;
}

/**
 * Shorten a string for a card title or a chat summary, breaking on a word.
 * @param {string} value
 * @param {number} max
 * @returns {string}
 */
export function truncate(value, max) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/**
 * @param {string} value
 * @returns {string} up to two initials, for an avatar
 */
export function initials(value) {
  return String(value ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}
