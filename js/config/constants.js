/**
 * @file Application-wide constants: storage keys, API bases, cache TTLs and
 * the controlled vocabularies (event types, RSVP statuses) the models validate
 * against. Nothing here depends on any other module.
 */

/**
 * Bumped whenever the shape or meaning of a stored record changes.
 * @see Store#migrate
 *
 * v2 — repairs events written before `toCoordinate()` existed, where a
 *      hand-typed venue stored latitude/longitude 0 instead of null.
 */
export const SCHEMA_VERSION = 2;

/** Every localStorage key lives under this prefix. */
export const NS = 'gather';

export const STORAGE_KEYS = {
  schemaVersion: `${NS}:schema-version`,
  events: `${NS}:events`,
  settings: `${NS}:settings`,
  draft: `${NS}:draft`,
  attendees: (eventId) => `${NS}:attendees:${eventId}`,
  assignments: (eventId) => `${NS}:assignments:${eventId}`,
  budget: (eventId) => `${NS}:budget:${eventId}`,
  cache: (hash) => `${NS}:cache:${hash}`,
};

/** Endpoints. Keyed providers are proxied; keyless ones are called directly. */
export const API = {
  /** Netlify function that injects the Geoapify key server-side. */
  geoapify: '/.netlify/functions/geoapify',
  /** Netlify function that injects the OpenWeatherMap key server-side. */
  weather: '/.netlify/functions/weather',
  /** Keyless, unlimited. */
  holidays: 'https://date.nager.at/api/v3',
  /** Keyless, unlimited. Returns an image, not JSON. */
  qr: 'https://api.qrserver.com/v1/create-qr-code/',
};

/** Cache lifetimes, in milliseconds. */
export const TTL = {
  weather: 60 * 60 * 1000, // 1 hour  — forecasts move
  holidays: 30 * 24 * 60 * 60 * 1000, // 30 days — a fixed calendar
  geocode: 7 * 24 * 60 * 60 * 1000, // 7 days  — places rarely move
};

/** Network behaviour for every request in the app. */
export const NETWORK = {
  timeoutMs: 8000,
  retries: 1,
  retryDelayMs: 600,
};

/** Above this probability of precipitation the rain-risk badge appears. */
export const RAIN_RISK_THRESHOLD = 0.4;

/** OpenWeatherMap returns 40 three-hour slots — five days of forecast. */
export const FORECAST_HORIZON_DAYS = 5;

/** Capacity fill percentage at which the bar turns amber. */
export const NEARLY_FULL_AT = 0.75;

export const EVENT_TYPES = [
  { id: 'service', labelKey: 'type.service', icon: 'heart' },
  { id: 'social', labelKey: 'type.social', icon: 'sparkle' },
  { id: 'sports', labelKey: 'type.sports', icon: 'ball' },
  { id: 'devotional', labelKey: 'type.devotional', icon: 'book' },
  { id: 'trip', labelKey: 'type.trip', icon: 'bus' },
];

export const EVENT_TYPE_IDS = EVENT_TYPES.map((t) => t.id);

export const EVENT_STATUSES = ['upcoming', 'past', 'cancelled'];

export const RSVP_STATUSES = ['going', 'maybe', 'declined', 'waitlist'];

export const SORT_OPTIONS = ['date-asc', 'date-desc', 'fill-desc'];

export const SUPPORTED_LANGS = ['en', 'es'];

export const THEMES = ['light', 'dark', 'system'];

/** Countries offered in settings. Nager.Date covers far more; these are the
 *  ones this app's users actually plan in, listed first for speed. */
export const COUNTRIES = [
  { code: 'SV', name: 'El Salvador' },
  { code: 'US', name: 'United States' },
  { code: 'MX', name: 'Mexico' },
  { code: 'GT', name: 'Guatemala' },
  { code: 'HN', name: 'Honduras' },
  { code: 'CR', name: 'Costa Rica' },
  { code: 'ES', name: 'Spain' },
];

export const DEFAULT_SETTINGS = {
  lang: 'en',
  theme: 'system',
  country: 'SV',
  defaultCapacity: 40,
  units: 'metric',
};

/** Query parameter that carries a Base64URL-encoded event in a share link. */
export const SHARE_PARAM = 'e';
