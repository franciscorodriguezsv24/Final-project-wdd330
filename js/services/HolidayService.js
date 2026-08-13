/**
 * @file HolidayService — Nager.Date public holidays.
 *
 * API #1. Keyless and unlimited, which is why it is the integration that
 * proves the whole pipeline end to end: ApiClient, TTL caching, normalized
 * errors and a degraded UI state, without a key or a proxy in the way.
 *
 * A representative element of the response array — nine attributes:
 *   {
 *     "date": "2026-08-06", "localName": "Día del Salvador del Mundo",
 *     "name": "Feast of San Salvador", "countryCode": "SV",
 *     "fixed": false, "global": true, "counties": null,
 *     "launchYear": null, "types": ["Public"]
 *   }
 *
 * @see https://date.nager.at/swagger/index.html
 */

import { api, ApiClient } from '../core/ApiClient.js';
import { API, TTL } from '../config/constants.js';
import { parseLocalDate, toLocalDateKey, daysBetween } from '../utils/dateUtils.js';

/**
 * One holiday, normalized into the shape the views actually consume.
 * @typedef {object} Holiday
 * @property {string} date        "YYYY-MM-DD"
 * @property {string} localName   the name people in the country actually use
 * @property {string} name        the English name
 * @property {string} countryCode
 * @property {boolean} global     false means it applies only to some counties
 * @property {string[]} counties
 * @property {string[]} types     "Public", "Bank", "Optional", …
 * @property {boolean} isPublic   derived: types includes "Public"
 */

export class HolidayService {
  /**
   * Every holiday in a country for a year.
   *
   * @param {number} year
   * @param {string} countryCode ISO 3166-1 alpha-2
   * @param {AbortSignal} [signal]
   * @returns {Promise<{ holidays: Holiday[], stale: boolean }>}
   */
  static async forYear(year, countryCode, signal) {
    const url = `${API.holidays}/PublicHolidays/${year}/${countryCode}`;

    const { data, stale } = await api.getJson(url, {
      ttl: TTL.holidays, // a fixed calendar — 30 days is generous but safe
      allowStale: true,
      signal,
    });

    if (!Array.isArray(data)) return { holidays: [], stale };

    return { holidays: data.map(HolidayService.#normalize), stale };
  }

  /**
   * The countries Nager.Date supports, for the Settings dropdown.
   * @returns {Promise<{ countryCode: string, name: string }[]>}
   */
  static async availableCountries() {
    try {
      const { data } = await api.getJson(`${API.holidays}/AvailableCountries`, {
        ttl: TTL.holidays,
      });
      return Array.isArray(data) ? data : [];
    } catch {
      // A missing country list is not worth showing an error for — the
      // hard-coded shortlist in constants.js covers the real use case.
      return [];
    }
  }

  /**
   * Holidays that fall on, or near, a given date.
   *
   * Fetches both the event's year and the next one when the date is in late
   * December, so a New Year's Day collision is not invisible.
   *
   * @param {string} startISO
   * @param {string} countryCode
   * @param {number} [windowDays] how far either side counts as "near"
   * @returns {Promise<{ exact: Holiday|null, nearby: Holiday[], stale: boolean }>}
   */
  static async checkDate(startISO, countryCode, windowDays = 3) {
    if (!startISO) return { exact: null, nearby: [], stale: false };

    const target = new Date(startISO);
    if (Number.isNaN(target.getTime())) return { exact: null, nearby: [], stale: false };

    const year = target.getFullYear();
    const targetKey = toLocalDateKey(target);

    const years = [year];
    if (target.getMonth() === 11) years.push(year + 1);
    if (target.getMonth() === 0) years.push(year - 1);

    const results = await Promise.allSettled(
      years.map((y) => HolidayService.forYear(y, countryCode))
    );

    const holidays = results
      .filter((result) => result.status === 'fulfilled')
      .flatMap((result) => result.value.holidays);

    const stale = results.some((r) => r.status === 'fulfilled' && r.value.stale);

    // Every request failing is a real failure the caller should know about.
    if (holidays.length === 0 && results.every((r) => r.status === 'rejected')) {
      throw results[0].reason;
    }

    const exact = holidays.find((holiday) => holiday.date === targetKey) ?? null;

    const nearby = holidays.filter((holiday) => {
      if (holiday.date === targetKey) return false;
      const distance = Math.abs(daysBetween(parseLocalDate(holiday.date), target));
      return distance <= windowDays;
    });

    return { exact, nearby, stale };
  }

  /**
   * A lookup keyed by date, for shading the calendar grid in one pass.
   * @param {number} year
   * @param {string} countryCode
   * @returns {Promise<Map<string, Holiday>>}
   */
  static async mapForYear(year, countryCode) {
    try {
      const { holidays } = await HolidayService.forYear(year, countryCode);
      return new Map(holidays.map((holiday) => [holiday.date, holiday]));
    } catch {
      // The calendar is fully usable without holiday shading, so a failure
      // here degrades silently rather than blocking the month grid.
      return new Map();
    }
  }

  /**
   * Suggest the nearest clear weekend when the chosen date is a holiday.
   * @param {string} startISO
   * @param {Holiday[]} holidays
   * @returns {string|null} "YYYY-MM-DD"
   */
  static suggestAlternative(startISO, holidays) {
    const taken = new Set(holidays.map((holiday) => holiday.date));
    const start = new Date(startISO);
    if (Number.isNaN(start.getTime())) return null;

    // Search out to three weeks, preferring Saturdays then Sundays.
    for (let offset = 1; offset <= 21; offset += 1) {
      for (const direction of [1, -1]) {
        const candidate = new Date(start);
        candidate.setDate(candidate.getDate() + offset * direction);
        const day = candidate.getDay();
        if (day !== 6 && day !== 0) continue;
        const key = toLocalDateKey(candidate);
        if (!taken.has(key) && candidate.getTime() > Date.now()) return key;
      }
    }
    return null;
  }

  /**
   * Vendor shape → internal view model. `types` is the field that decides
   * whether a holiday actually closes anything, so it is surfaced as a boolean.
   * @param {object} raw
   * @returns {Holiday}
   */
  static #normalize(raw) {
    const types = Array.isArray(raw.types) ? raw.types : [];
    return {
      date: String(raw.date ?? '').slice(0, 10),
      localName: raw.localName ?? raw.name ?? '',
      name: raw.name ?? raw.localName ?? '',
      countryCode: raw.countryCode ?? '',
      global: raw.global !== false,
      counties: Array.isArray(raw.counties) ? raw.counties : [],
      types,
      isPublic: types.includes('Public'),
    };
  }
}

/** Exported for the rare caller that needs to build its own URL. */
export const holidayUrl = (year, countryCode) =>
  ApiClient.buildUrl(`${API.holidays}/PublicHolidays/${year}/${countryCode}`);
