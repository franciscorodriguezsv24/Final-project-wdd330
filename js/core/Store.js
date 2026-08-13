/**
 * @file Store — the only module in the application that touches Web Storage.
 *
 * Everything else goes through it, which buys four things:
 *   1. JSON serialization and namespacing in one place.
 *   2. Schema versioning and numbered migrations, so records written by an
 *      older build do not crash a newer one.
 *   3. QuotaExceededError handling with a real message instead of a throw.
 *   4. An in-memory fallback when storage is blocked, which is what happens in
 *      some private-browsing modes. The app stays usable for the session.
 */

import { SCHEMA_VERSION, STORAGE_KEYS, NS } from '../config/constants.js';
import { bus, TOPICS } from './EventBus.js';

/**
 * Drop-in stand-in for the Storage interface, used when the real one throws.
 * @implements {Pick<Storage, 'getItem'|'setItem'|'removeItem'|'key'|'length'>}
 */
class MemoryStorage {
  #map = new Map();

  get length() {
    return this.#map.size;
  }
  key(index) {
    return [...this.#map.keys()][index] ?? null;
  }
  getItem(key) {
    return this.#map.has(key) ? this.#map.get(key) : null;
  }
  setItem(key, value) {
    this.#map.set(key, String(value));
  }
  removeItem(key) {
    this.#map.delete(key);
  }
  clear() {
    this.#map.clear();
  }
}

/**
 * Probe a Storage implementation. Safari in private mode exposes localStorage
 * but throws on write, so a read test alone is not enough.
 * @param {'localStorage'|'sessionStorage'} which
 * @returns {Storage|MemoryStorage}
 */
function resolveStorage(which) {
  try {
    const candidate = window[which];
    const probe = `${NS}:__probe__`;
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    return candidate;
  } catch {
    console.warn(`${which} is unavailable; falling back to in-memory storage.`);
    return new MemoryStorage();
  }
}

export class Store {
  /**
   * @param {{ storage?: Storage, session?: Storage }} [options]
   */
  constructor(options = {}) {
    this.local = options.storage ?? resolveStorage('localStorage');
    this.session = options.session ?? resolveStorage('sessionStorage');
    this.migrate();
  }

  /**
   * Read and parse a namespaced value.
   * @template T
   * @param {string} key
   * @param {T} fallback returned when the key is absent or the JSON is corrupt
   * @param {boolean} [useSession]
   * @returns {T}
   */
  get(key, fallback = null, useSession = false) {
    const storage = useSession ? this.session : this.local;
    try {
      const raw = storage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      // A corrupt record should degrade to the default, never break the page.
      console.warn(`Store: could not parse "${key}", using fallback.`, error);
      return fallback;
    }
  }

  /**
   * Serialize and write a value.
   * @param {string} key
   * @param {unknown} value
   * @param {boolean} [useSession]
   * @returns {boolean} false when the write failed (quota, blocked storage)
   */
  set(key, value, useSession = false) {
    const storage = useSession ? this.session : this.local;
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      if (this.#isQuotaError(error)) {
        // Caches are disposable — reclaim them and try the write once more.
        const reclaimed = this.pruneCache();
        if (reclaimed > 0) {
          try {
            storage.setItem(key, JSON.stringify(value));
            return true;
          } catch {
            /* fall through to the reported failure below */
          }
        }
        bus.emit(TOPICS.storageError, {
          reason: 'quota',
          message: 'Storage is full. Delete an old event or clear cached data in Settings.',
        });
      } else {
        bus.emit(TOPICS.storageError, { reason: 'unknown', message: String(error) });
      }
      console.error(`Store: write to "${key}" failed.`, error);
      return false;
    }
  }

  /** @param {string} key @param {boolean} [useSession] */
  remove(key, useSession = false) {
    const storage = useSession ? this.session : this.local;
    try {
      storage.removeItem(key);
    } catch (error) {
      console.error(`Store: remove "${key}" failed.`, error);
    }
  }

  /**
   * Every key this app owns, in insertion order.
   * @returns {string[]}
   */
  keys() {
    const found = [];
    for (let i = 0; i < this.local.length; i += 1) {
      const key = this.local.key(i);
      if (key && key.startsWith(`${NS}:`)) found.push(key);
    }
    return found;
  }

  /**
   * Delete every cached API response.
   * @returns {number} how many entries were removed
   */
  pruneCache() {
    const cacheKeys = this.keys().filter((key) => key.startsWith(`${NS}:cache:`));
    cacheKeys.forEach((key) => this.remove(key));
    return cacheKeys.length;
  }

  /**
   * Export the entire dataset — the "download my data" button in Settings.
   * @returns {Record<string, unknown>}
   */
  exportAll() {
    return this.keys().reduce((out, key) => {
      out[key] = this.get(key);
      return out;
    }, {});
  }

  /** Erase every Gather key from local and session storage. */
  eraseAll() {
    this.keys().forEach((key) => this.remove(key));
    this.remove(STORAGE_KEYS.draft, true);
    this.set(STORAGE_KEYS.schemaVersion, SCHEMA_VERSION);
  }

  /**
   * Run numbered migrations from the stored version up to SCHEMA_VERSION.
   *
   * Each migration is a pure function over the whole store, registered against
   * the version it upgrades *to*. A fresh install simply stamps the current
   * version and runs nothing.
   */
  migrate() {
    const stored = this.get(STORAGE_KEYS.schemaVersion, null);

    if (stored === null) {
      this.set(STORAGE_KEYS.schemaVersion, SCHEMA_VERSION);
      return;
    }
    if (stored === SCHEMA_VERSION) return;

    /**
     * @type {Record<number, (store: Store) => void>}
     * Add an entry here whenever SCHEMA_VERSION is bumped.
     */
    const migrations = {
      /**
       * Events created before the coordinate coercion was fixed stored
       * latitude/longitude 0 for a hand-typed venue, because `Number(null)`
       * is 0 and passes `Number.isFinite`. Those events request a map of
       * Null Island and a forecast for the Gulf of Guinea, so reset the
       * exact 0/0 pair back to "unknown".
       */
      2: (target) => {
        const events = target.get(STORAGE_KEYS.events, []);
        if (!Array.isArray(events)) return;

        let repaired = 0;
        const next = events.map((event) => {
          const location = event?.location;
          if (!location) return event;
          if (location.lat === 0 && location.lng === 0) {
            repaired += 1;
            return { ...event, location: { ...location, lat: null, lng: null } };
          }
          return event;
        });

        if (repaired > 0) {
          target.set(STORAGE_KEYS.events, next);
          console.warn(`Store: repaired ${repaired} event(s) with 0/0 coordinates.`);
        }
      },
    };

    for (let version = stored + 1; version <= SCHEMA_VERSION; version += 1) {
      const migration = migrations[version];
      if (!migration) continue;
      try {
        migration(this);
      } catch (error) {
        console.error(`Store: migration to v${version} failed.`, error);
      }
    }

    this.set(STORAGE_KEYS.schemaVersion, SCHEMA_VERSION);
  }

  /**
   * Browsers disagree on how a full-storage error is reported.
   * @param {unknown} error
   */
  #isQuotaError(error) {
    if (!(error instanceof DOMException)) return false;
    return (
      error.name === 'QuotaExceededError' ||
      error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      error.code === 22 ||
      error.code === 1014
    );
  }
}

/** The single Store shared by the whole application. */
export const store = new Store();
