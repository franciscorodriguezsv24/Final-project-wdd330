/**
 * @file PlacesService — Geoapify geocoding autocomplete and static maps.
 *
 * API #2, and the anchor integration: the coordinates this call returns are
 * the input to the weather request, so venue search is what makes the forecast
 * possible at all.
 *
 * Geoapify returns GeoJSON: a `features[]` array of up to 20 matches, each
 * with a `properties` object carrying roughly 22 attributes plus nested
 * `rank`, `timezone` and `bbox`. None of that can be rendered directly, so
 * `#normalize` flattens it into the five-field location object stored on an
 * event, keeping the handful of extra fields the UI actually shows.
 *
 * @see https://apidocs.geoapify.com/docs/geocoding/autocomplete/
 */

import { api, ApiClient, ApiError } from '../core/ApiClient.js';
import { API, TTL } from '../config/constants.js';
import { localKeys, proxyUnavailable } from '../config/keys.js';

/**
 * A place, flattened from GeoJSON into what the app stores and shows.
 * @typedef {object} Place
 * @property {string} placeId
 * @property {string} name        the venue name, or the street line
 * @property {string} formatted   the full one-line address
 * @property {string} city
 * @property {string} state
 * @property {string} country
 * @property {string} countryCode
 * @property {string} postcode
 * @property {number} lat
 * @property {number} lng
 * @property {string} category
 * @property {string} timezone
 * @property {number} confidence  0–1, from rank.confidence
 */

export class PlacesService {
  /**
   * Search-as-you-type venue lookup.
   *
   * @param {string} text free text, e.g. "Parque Cuscatlán"
   * @param {object} [options]
   * @param {string} [options.countryCode] biases results to one country
   * @param {number} [options.limit]
   * @param {string} [options.lang]
   * @param {AbortSignal} [options.signal] the previous keystroke's request is
   *   aborted by the caller, so only the latest search is in flight
   * @returns {Promise<Place[]>}
   */
  static async autocomplete(text, options = {}) {
    const query = String(text ?? '').trim();
    // Below three characters the result set is noise, and it burns quota.
    if (query.length < 3) return [];

    const params = {
      text: query,
      limit: options.limit ?? 8,
      lang: options.lang ?? 'en',
      filter: options.countryCode ? `countrycode:${options.countryCode.toLowerCase()}` : undefined,
    };

    const data = await PlacesService.#request('autocomplete', params, options.signal);
    const features = Array.isArray(data?.features) ? data.features : [];
    return features.map(PlacesService.#normalize).filter((place) => place.name);
  }

  /**
   * Build the static map image URL for an event's coordinates.
   *
   * Returned as a URL rather than fetched, because it is an image: the browser
   * loads it through an <img> with lazy loading, which costs nothing until the
   * map scrolls into view.
   *
   * @param {{ lat: number, lng: number }} coords
   * @param {object} [options]
   * @param {number} [options.zoom]
   * @param {number} [options.width]
   * @param {number} [options.height]
   * @param {boolean} [options.forceDirect] skip the proxy and use a local key.
   *   The proxy is the default, but nothing has *proven* it exists at this
   *   point — unlike the JSON endpoints, an image URL is handed to the browser
   *   rather than fetched here, so there is no response to inspect. The caller
   *   retries with this flag when the <img> fails to load, which is what makes
   *   the map work under a plain static server as well as on Netlify.
   * @returns {Promise<string|null>} null when no key is reachable
   */
  static async staticMapUrl(coords, options = {}) {
    if (!Number.isFinite(coords?.lat) || !Number.isFinite(coords?.lng)) return null;

    const { lat, lng } = coords;
    const zoom = options.zoom ?? 15;
    const width = options.width ?? 640;
    const height = options.height ?? 400;

    const params = {
      style: 'osm-bright',
      width,
      height,
      // Geoapify wants a doubled scale for crisp output on a phone.
      scaleFactor: 2,
      center: `lonlat:${lng},${lat}`,
      zoom,
      // The colour must be a raw '#'. Pre-encoding it as '%23' is a trap:
      // ApiClient.buildUrl passes every value through URLSearchParams, which
      // escapes the '%' itself and sends '%2523'. Geoapify then rejects the
      // whole marker with a 400. Let the URL layer do the encoding once.
      marker: `lonlat:${lng},${lat};color:#ff7a45;size:large`,
    };

    if (!options.forceDirect && !proxyUnavailable.geoapify) {
      return ApiClient.buildUrl(API.geoapify, { ...params, endpoint: 'staticmap' });
    }

    const keys = await localKeys();
    if (!keys.geoapify) return null;
    return ApiClient.buildUrl('https://maps.geoapify.com/v1/staticmap', {
      ...params,
      apiKey: keys.geoapify,
    });
  }

  /**
   * A deep link that hands off to whatever navigation app the phone uses.
   * @param {{ lat: number|null, lng: number|null, name?: string, address?: string }} location
   * @returns {string}
   */
  static directionsUrl(location) {
    if (Number.isFinite(location?.lat) && Number.isFinite(location?.lng)) {
      return `https://www.google.com/maps/dir/?api=1&destination=${location.lat},${location.lng}`;
    }
    const query = encodeURIComponent(
      [location?.name, location?.address].filter(Boolean).join(', ')
    );
    return `https://www.google.com/maps/search/?api=1&query=${query}`;
  }

  /**
   * Route a request through the Netlify proxy, falling back to a direct call
   * with a local key when the proxy is not deployed.
   *
   * @param {string} endpoint
   * @param {Record<string, unknown>} params
   * @param {AbortSignal} [signal]
   * @returns {Promise<unknown>}
   */
  static async #request(endpoint, params, signal) {
    if (!proxyUnavailable.geoapify) {
      try {
        const url = ApiClient.buildUrl(API.geoapify, { ...params, endpoint });
        const { data } = await api.getJson(url, { ttl: TTL.geocode, signal });
        return data;
      } catch (error) {
        // A 404 means the function is not deployed. Anything else is a real
        // failure and must surface rather than being masked by the fallback.
        const isMissingProxy = error instanceof ApiError && error.status === 404;
        if (!isMissingProxy) throw error;
        proxyUnavailable.geoapify = true;
        console.warn('Geoapify proxy not found; using the local key fallback.');
      }
    }

    const keys = await localKeys();
    if (!keys.geoapify) {
      throw new ApiError('No Geoapify key is available.', { kind: 'http', status: 401 });
    }

    const url = ApiClient.buildUrl(`https://api.geoapify.com/v1/geocode/${endpoint}`, {
      ...params,
      apiKey: keys.geoapify,
    });
    const { data } = await api.getJson(url, { ttl: TTL.geocode, signal });
    return data;
  }

  /**
   * One GeoJSON feature → one flat Place.
   *
   * The 22-attribute `properties` object collapses to the fields that are
   * actually rendered, and `name` falls back through several candidates
   * because Geoapify only sets it for named venues, not for plain addresses.
   *
   * @param {object} feature
   * @returns {Place}
   */
  static #normalize(feature) {
    const p = feature?.properties ?? {};
    const [lng, lat] = feature?.geometry?.coordinates ?? [p.lon, p.lat];

    const name =
      p.name ||
      [p.address_line1, p.street].find(Boolean) ||
      [p.housenumber, p.street].filter(Boolean).join(' ') ||
      p.suburb ||
      p.city ||
      '';

    return {
      placeId: p.place_id ?? '',
      name,
      formatted: p.formatted ?? [p.address_line1, p.address_line2].filter(Boolean).join(', '),
      city: p.city ?? p.county ?? '',
      state: p.state ?? '',
      country: p.country ?? '',
      countryCode: (p.country_code ?? '').toUpperCase(),
      postcode: p.postcode ?? '',
      lat: Number(lat),
      lng: Number(lng),
      category: p.category ?? p.result_type ?? '',
      timezone: p.timezone?.name ?? '',
      confidence: Number(p.rank?.confidence ?? 0),
    };
  }

  /**
   * A Place → the five-field location object stored on an event.
   * @param {Place} place
   * @returns {{ name: string, address: string, lat: number, lng: number, placeId: string }}
   */
  static toLocation(place) {
    return {
      name: place.name,
      address: place.formatted,
      lat: place.lat,
      lng: place.lng,
      placeId: place.placeId,
    };
  }
}
