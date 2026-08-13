/**
 * @file id.js — identifier generation.
 */

/**
 * A collision-resistant id. Prefers crypto.randomUUID, which is available in
 * every browser this app targets, but falls back for non-secure contexts
 * (plain http on a LAN address during device testing) where it is undefined.
 *
 * @param {string} [prefix]
 * @returns {string}
 */
export function uid(prefix = '') {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${raw}` : raw;
}

/**
 * A short, URL-safe id for things a human might read aloud or type.
 * @returns {string}
 */
export function shortId() {
  const alphabet = '23456789abcdefghjkmnpqrstuvwxyz';
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('');
}
