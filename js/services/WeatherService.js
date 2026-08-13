/**
 * @file WeatherService — OpenWeatherMap 5-day / 3-hour forecast.
 *
 * API #3. This is where most of the JSON-to-view-model work in the project
 * lives, because the response cannot be rendered at all as it arrives:
 *
 *   - It is a `list[]` of FORTY three-hour slots across five days, plus a
 *     `city` object. The event happens at one instant, so `#nearestSlot`
 *     converts the event's ISO start time to a Unix timestamp and finds the
 *     slot with the smallest absolute difference.
 *   - The whole response is rejected when the event falls outside the five-day
 *     horizon, rather than showing the last slot as if it were relevant.
 *   - Rain risk is a value the API does not return: it is derived from `pop`
 *     and the `weather[].id` condition code.
 *
 * @see https://openweathermap.org/forecast5
 */

import { api, ApiClient, ApiError } from '../core/ApiClient.js';
import { API, TTL, RAIN_RISK_THRESHOLD, FORECAST_HORIZON_DAYS } from '../config/constants.js';
import { localKeys, proxyUnavailable } from '../config/keys.js';
import { isWithinForecastWindow } from '../utils/dateUtils.js';

/**
 * The forecast for one moment, normalized.
 * @typedef {object} Forecast
 * @property {string} timeISO      the slot this describes
 * @property {number} tempC
 * @property {number} feelsLikeC
 * @property {number} tempMinC
 * @property {number} tempMaxC
 * @property {number} humidity     percent
 * @property {number} pressure     hPa
 * @property {number} windSpeed    m/s
 * @property {number} windGust     m/s
 * @property {number} cloudiness   percent
 * @property {number} visibility   metres
 * @property {number} pop          0–1 probability of precipitation
 * @property {number} conditionId  OWM condition code
 * @property {string} condition    e.g. "Rain"
 * @property {string} description  e.g. "light rain"
 * @property {string} icon         OWM icon code
 * @property {boolean} isDaytime
 * @property {string} cityName
 * @property {boolean} rainRisk    derived
 * @property {number} hoursFromEvent how far the slot sits from the start time
 */

export class WeatherService {
  /**
   * The forecast for an event, or null when one is not applicable.
   *
   * A view calls this and receives a clean object; it never learns that an API
   * exists, what shape it returns, or that forty slots were filtered to one.
   *
   * @param {import('../models/EventModel.js').EventModel} event
   * @param {{ units?: 'metric'|'imperial', signal?: AbortSignal }} [options]
   * @returns {Promise<{ forecast: Forecast|null, stale: boolean, reason?: string }>}
   */
  static async forEvent(event, options = {}) {
    if (!event.isOutdoor) return { forecast: null, stale: false, reason: 'indoor' };
    if (!event.hasCoordinates) return { forecast: null, stale: false, reason: 'no-coordinates' };
    if (!isWithinForecastWindow(event.startISO, FORECAST_HORIZON_DAYS)) {
      return { forecast: null, stale: false, reason: 'out-of-range' };
    }

    const { data, stale } = await WeatherService.#request(
      { lat: event.location.lat, lon: event.location.lng },
      options.signal
    );

    const slot = WeatherService.#nearestSlot(data, event.startISO);
    if (!slot) return { forecast: null, stale, reason: 'no-slot' };

    return {
      forecast: WeatherService.#normalize(slot, data?.city, event.startISO),
      stale,
    };
  }

  /**
   * Forecasts for several events at once, for the dashboard's rain badges.
   *
   * Requests run concurrently and failures resolve to null, so one dead
   * request cannot stop the other cards from rendering their badge.
   *
   * @param {import('../models/EventModel.js').EventModel[]} events
   * @returns {Promise<Map<string, Forecast>>} keyed by event id
   */
  static async forEvents(events) {
    const candidates = events.filter((event) => event.wantsForecast);
    if (candidates.length === 0) return new Map();

    const settled = await Promise.allSettled(
      candidates.map((event) =>
        WeatherService.forEvent(event).then((result) => [event.id, result.forecast])
      )
    );

    const map = new Map();
    settled.forEach((result) => {
      if (result.status !== 'fulfilled') return;
      const [id, forecast] = result.value;
      if (forecast) map.set(id, forecast);
    });
    return map;
  }

  /**
   * @param {{ lat: number, lon: number }} coords
   * @param {AbortSignal} [signal]
   * @returns {Promise<{ data: unknown, stale: boolean }>}
   */
  static async #request(coords, signal) {
    // Always request metric; the display unit is a presentation concern that
    // format.js converts, so switching units never costs a network call.
    const params = { lat: coords.lat, lon: coords.lon, units: 'metric' };

    if (!proxyUnavailable.weather) {
      try {
        const url = ApiClient.buildUrl(API.weather, params);
        return await api.getJson(url, { ttl: TTL.weather, signal });
      } catch (error) {
        const isMissingProxy = error instanceof ApiError && error.status === 404;
        if (!isMissingProxy) throw error;
        proxyUnavailable.weather = true;
        console.warn('OpenWeatherMap proxy not found; using the local key fallback.');
      }
    }

    const keys = await localKeys();
    if (!keys.openweather) {
      throw new ApiError('No OpenWeatherMap key is available.', { kind: 'http', status: 401 });
    }

    const url = ApiClient.buildUrl('https://api.openweathermap.org/data/2.5/forecast', {
      ...params,
      appid: keys.openweather,
    });
    return api.getJson(url, { ttl: TTL.weather, signal });
  }

  /**
   * Pick the three-hour slot closest to the event's start time.
   *
   * The list is chronological, but scanning for the minimum difference is both
   * clearer and safe against a provider ever returning them out of order.
   *
   * @param {object} data
   * @param {string} startISO
   * @returns {object|null}
   */
  static #nearestSlot(data, startISO) {
    const slots = Array.isArray(data?.list) ? data.list : [];
    if (slots.length === 0) return null;

    const targetUnix = Math.floor(new Date(startISO).getTime() / 1000);
    if (Number.isNaN(targetUnix)) return null;

    let best = null;
    let bestDistance = Infinity;

    for (const slot of slots) {
      const distance = Math.abs(Number(slot.dt) - targetUnix);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = slot;
      }
    }

    // More than four and a half hours away means the event sits outside the
    // window this response covers; showing that slot would be misleading.
    if (bestDistance > 4.5 * 3600) return null;

    return best;
  }

  /**
   * One OWM slot → one flat Forecast, with rain risk derived.
   * @param {object} slot
   * @param {object} city
   * @param {string} startISO
   * @returns {Forecast}
   */
  static #normalize(slot, city, startISO) {
    const main = slot.main ?? {};
    const weather = Array.isArray(slot.weather) ? (slot.weather[0] ?? {}) : {};
    const pop = Number(slot.pop ?? 0);
    const conditionId = Number(weather.id ?? 800);

    return {
      timeISO: new Date(Number(slot.dt) * 1000).toISOString(),
      tempC: Number(main.temp),
      feelsLikeC: Number(main.feels_like),
      tempMinC: Number(main.temp_min),
      tempMaxC: Number(main.temp_max),
      humidity: Number(main.humidity),
      pressure: Number(main.pressure),
      windSpeed: Number(slot.wind?.speed ?? 0),
      windGust: Number(slot.wind?.gust ?? 0),
      cloudiness: Number(slot.clouds?.all ?? 0),
      visibility: Number(slot.visibility ?? 0),
      pop,
      conditionId,
      condition: weather.main ?? '',
      description: weather.description ?? '',
      icon: weather.icon ?? '',
      isDaytime: slot.sys?.pod !== 'n',
      cityName: city?.name ?? '',
      rainRisk: WeatherService.isRainRisk(pop, conditionId),
      hoursFromEvent: Math.round(
        Math.abs(Number(slot.dt) * 1000 - new Date(startISO).getTime()) / 3_600_000
      ),
    };
  }

  /**
   * Rain risk is not a field OpenWeatherMap returns — it is derived.
   *
   * A high probability of precipitation is the main signal, but the condition
   * code matters too: thunderstorms (2xx) ruin an outdoor activity even at a
   * modest probability, while drizzle (3xx) does not.
   *
   * @param {number} pop 0–1
   * @param {number} conditionId
   * @returns {boolean}
   */
  static isRainRisk(pop, conditionId) {
    if (conditionId >= 200 && conditionId < 300) return true; // thunderstorm
    if (conditionId >= 500 && conditionId < 600 && pop >= 0.25) return true; // rain
    return pop >= RAIN_RISK_THRESHOLD;
  }

  /**
   * Map an OWM condition code onto an icon in our own sprite, so the interface
   * never depends on a third party's image server.
   * @param {number} conditionId
   * @param {boolean} [isDaytime]
   * @returns {string}
   */
  static iconFor(conditionId, isDaytime = true) {
    if (conditionId >= 200 && conditionId < 300) return 'storm';
    if (conditionId >= 300 && conditionId < 500) return 'drizzle';
    if (conditionId >= 500 && conditionId < 600) return 'rain';
    if (conditionId >= 600 && conditionId < 700) return 'snow';
    if (conditionId >= 700 && conditionId < 800) return 'fog';
    if (conditionId === 800) return isDaytime ? 'sun' : 'moon';
    return 'cloud';
  }
}
