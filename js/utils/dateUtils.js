/**
 * @file dateUtils.js — all date arithmetic in the application lives here.
 *
 * Two rules keep plain `Date` from quietly breaking:
 *   1. Store everything as ISO 8601, format only at the render boundary.
 *   2. Never parse a bare "YYYY-MM-DD" with `new Date()` — the spec treats it
 *      as UTC, which renders a day early west of Greenwich. `parseLocalDate`
 *      below builds the date from its parts instead.
 */

import { SUPPORTED_LANGS } from '../config/constants.js';

const MS_PER_DAY = 86_400_000;

/** @param {string} lang @returns {string} a BCP-47 tag Intl understands */
function localeFor(lang) {
  return SUPPORTED_LANGS.includes(lang) ? (lang === 'es' ? 'es-SV' : 'en-US') : 'en-US';
}

/**
 * Parse "YYYY-MM-DD" as a LOCAL date at midnight, not as UTC.
 * @param {string} isoDate
 * @returns {Date}
 */
export function parseLocalDate(isoDate) {
  const [year, month, day] = String(isoDate).slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * A Date → "YYYY-MM-DD" using LOCAL parts, so the calendar grid and the
 * holiday list agree on which day a cell represents.
 * @param {Date} date
 * @returns {string}
 */
export function toLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * A Date → the value an <input type="datetime-local"> expects.
 * @param {Date} date
 * @returns {string}
 */
export function toDatetimeLocalValue(date) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${toLocalDateKey(date)}T${hours}:${minutes}`;
}

/** @param {unknown} value @returns {boolean} */
export function isValidISO(value) {
  if (typeof value !== 'string' || value.length < 10) return false;
  return !Number.isNaN(new Date(value).getTime());
}

/** @param {Date} date @param {number} days @returns {Date} */
export function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** @param {Date} date @param {number} months @returns {Date} */
export function addMonths(date, months) {
  const next = new Date(date.getFullYear(), date.getMonth() + months, 1);
  return next;
}

/** @param {Date} a @param {Date} b @returns {boolean} */
export function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** @param {Date} date @returns {Date} midnight, local */
export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Whole days between two instants, ignoring the time of day.
 * @param {Date|string} from
 * @param {Date|string} to
 * @returns {number}
 */
export function daysBetween(from, to) {
  const a = startOfDay(from instanceof Date ? from : new Date(from));
  const b = startOfDay(to instanceof Date ? to : new Date(to));
  return Math.round((b - a) / MS_PER_DAY);
}

/**
 * Build a six-row month grid by hand — no calendar library.
 *
 * Always 42 cells so the grid never reflows between a 4-row and a 6-row month,
 * with the leading and trailing days marked `outside` for dimming.
 *
 * @param {number} year
 * @param {number} month 0-indexed, matching Date
 * @param {number} [weekStartsOn] 0 = Sunday
 * @returns {{ date: Date, key: string, dayOfMonth: number, outside: boolean, isToday: boolean }[]}
 */
export function buildMonthGrid(year, month, weekStartsOn = 0) {
  const firstOfMonth = new Date(year, month, 1);
  const offset = (firstOfMonth.getDay() - weekStartsOn + 7) % 7;
  const gridStart = addDays(firstOfMonth, -offset);
  const today = new Date();

  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(gridStart, index);
    return {
      date,
      key: toLocalDateKey(date),
      dayOfMonth: date.getDate(),
      outside: date.getMonth() !== month,
      isToday: isSameDay(date, today),
    };
  });
}

/**
 * Localized weekday initials in display order.
 * @param {string} lang
 * @param {number} [weekStartsOn]
 * @returns {string[]}
 */
export function weekdayNames(lang, weekStartsOn = 0) {
  const formatter = new Intl.DateTimeFormat(localeFor(lang), { weekday: 'short' });
  // 2024-01-07 was a Sunday — a stable anchor for generating names.
  const sunday = new Date(2024, 0, 7);
  return Array.from({ length: 7 }, (_, index) =>
    formatter.format(addDays(sunday, (index + weekStartsOn) % 7))
  );
}

/**
 * @param {number} year
 * @param {number} month 0-indexed
 * @param {string} lang
 * @returns {string} e.g. "March 2026"
 */
export function monthLabel(year, month, lang) {
  return new Intl.DateTimeFormat(localeFor(lang), {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month, 1));
}

/**
 * @param {string} iso
 * @param {string} lang
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function formatDateTime(iso, lang, options = {}) {
  if (!isValidISO(iso)) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...options,
  }).format(new Date(iso));
}

/** @param {string} iso @param {string} lang @returns {string} */
export function formatDate(iso, lang) {
  if (!isValidISO(iso)) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
}

/** @param {string} iso @param {string} lang @returns {string} */
export function formatTime(iso, lang) {
  if (!isValidISO(iso)) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), { timeStyle: 'short' }).format(new Date(iso));
}

/**
 * "in 3 days", "hace 2 horas" — via Intl, never string concatenation.
 * @param {string} iso
 * @param {string} lang
 * @returns {string}
 */
export function formatRelative(iso, lang) {
  if (!isValidISO(iso)) return '—';
  const formatter = new Intl.RelativeTimeFormat(localeFor(lang), { numeric: 'auto' });
  const diffMs = new Date(iso).getTime() - Date.now();
  const diffDays = Math.round(diffMs / MS_PER_DAY);

  if (Math.abs(diffDays) >= 30) return formatter.format(Math.round(diffDays / 30), 'month');
  if (Math.abs(diffDays) >= 1) return formatter.format(diffDays, 'day');

  const diffHours = Math.round(diffMs / 3_600_000);
  if (Math.abs(diffHours) >= 1) return formatter.format(diffHours, 'hour');

  return formatter.format(Math.round(diffMs / 60_000), 'minute');
}

/**
 * The compact date chip on an event card, e.g. "MAR 14".
 * @param {string} iso
 * @param {string} lang
 * @returns {string}
 */
export function formatDateChip(iso, lang) {
  if (!isValidISO(iso)) return '—';
  const date = new Date(iso);
  const month = new Intl.DateTimeFormat(localeFor(lang), { month: 'short' })
    .format(date)
    .toUpperCase()
    .replace('.', '');
  return `${month} ${date.getDate()}`;
}

/**
 * RFC 5545 wants UTC basic format: 20260314T183000Z.
 * @param {string} iso
 * @returns {string}
 */
export function toIcsStamp(iso) {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/**
 * Whether an instant falls inside the forecast horizon. Anything outside it
 * gets no weather strip at all rather than a misleading one.
 * @param {string} iso
 * @param {number} horizonDays
 * @returns {boolean}
 */
export function isWithinForecastWindow(iso, horizonDays) {
  if (!isValidISO(iso)) return false;
  const target = new Date(iso).getTime();
  const now = Date.now();
  return target >= now - 3 * 3_600_000 && target <= now + horizonDays * MS_PER_DAY;
}
