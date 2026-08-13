/**
 * @file ApiClient — the only module in the application that calls fetch().
 *
 * Every network feature in Gather goes through one instance, which gives the
 * whole app a single place to reason about failure:
 *
 *   - a timeout, via AbortController, so a hung request cannot hang a view
 *   - one retry with backoff, but only for errors worth retrying
 *   - a TTL cache in localStorage, so a repeat visit costs nothing and a
 *     cached payload doubles as the offline fallback
 *   - normalized ApiError objects, so views render one consistent failure UI
 */

import { NETWORK, STORAGE_KEYS } from '../config/constants.js';
import { store } from './Store.js';

/**
 * A network or HTTP failure, in the one shape every view knows how to render.
 */
export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ kind: 'timeout'|'offline'|'http'|'parse'|'unknown', status?: number, url?: string, cause?: unknown }} details
   */
  constructor(message, details) {
    super(message);
    this.name = 'ApiError';
    this.kind = details.kind;
    this.status = details.status ?? null;
    this.url = details.url ?? null;
    this.cause = details.cause ?? null;
  }

  /** True when trying again might actually work. */
  get retryable() {
    return this.kind === 'timeout' || this.kind === 'offline' || (this.status ?? 0) >= 500;
  }
}

/**
 * A stable, short cache key for a URL. djb2 — not cryptographic, just a fast
 * way to keep localStorage keys short and collision-resistant enough.
 * @param {string} input
 * @returns {string}
 */
function hash(input) {
  let h = 5381;
  for (let i = 0; i < input.length; i += 1) {
    h = ((h << 5) + h + input.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class ApiClient {
  /**
   * @param {{ timeoutMs?: number, retries?: number, retryDelayMs?: number }} [options]
   */
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs ?? NETWORK.timeoutMs;
    this.retries = options.retries ?? NETWORK.retries;
    this.retryDelayMs = options.retryDelayMs ?? NETWORK.retryDelayMs;
    /** In-flight requests, keyed by URL, so two components asking for the same
     *  thing in the same tick share one network call. */
    this.inFlight = new Map();
  }

  /**
   * Fetch JSON with caching, timeout, retry and normalized errors.
   *
   * @param {string} url
   * @param {object} [options]
   * @param {number} [options.ttl] cache lifetime in ms; 0 disables caching
   * @param {boolean} [options.allowStale] on failure, serve an expired cache
   *   entry rather than throwing. This is what keeps the check-in screen and
   *   the event detail page working at a venue with no signal.
   * @param {AbortSignal} [options.signal] caller-supplied cancellation
   * @returns {Promise<{ data: unknown, fromCache: boolean, stale: boolean }>}
   */
  async getJson(url, options = {}) {
    const { ttl = 0, allowStale = true, signal } = options;
    const cacheKey = STORAGE_KEYS.cache(hash(url));

    if (ttl > 0) {
      const fresh = this.#readCache(cacheKey, { requireFresh: true });
      if (fresh) return { data: fresh.payload, fromCache: true, stale: false };
    }

    if (this.inFlight.has(url)) {
      return this.inFlight.get(url);
    }

    const request = this.#fetchWithRetry(url, signal)
      .then((data) => {
        if (ttl > 0) this.#writeCache(cacheKey, data, ttl);
        return { data, fromCache: false, stale: false };
      })
      .catch((error) => {
        if (allowStale) {
          const stale = this.#readCache(cacheKey, { requireFresh: false });
          if (stale) {
            console.warn(`ApiClient: serving stale cache for ${url}`, error);
            return { data: stale.payload, fromCache: true, stale: true };
          }
        }
        throw error;
      })
      .finally(() => {
        this.inFlight.delete(url);
      });

    this.inFlight.set(url, request);
    return request;
  }

  /**
   * Build a URL with query parameters, skipping empty values.
   * @param {string} base
   * @param {Record<string, string|number|boolean|undefined|null>} params
   * @returns {string}
   */
  static buildUrl(base, params = {}) {
    const url = new URL(base, window.location.origin);
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return;
      url.searchParams.set(key, String(value));
    });
    return url.toString();
  }

  /**
   * One fetch attempt plus up to `retries` retries, with a fixed backoff.
   * @param {string} url
   * @param {AbortSignal} [externalSignal]
   * @returns {Promise<unknown>}
   */
  async #fetchWithRetry(url, externalSignal) {
    let lastError;

    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        return await this.#fetchOnce(url, externalSignal);
      } catch (error) {
        lastError = error;
        const worthRetrying = error instanceof ApiError && error.retryable;
        // A caller-triggered abort must not be retried — the view is gone.
        if (externalSignal?.aborted || !worthRetrying || attempt === this.retries) break;
        await sleep(this.retryDelayMs * (attempt + 1));
      }
    }

    throw lastError;
  }

  /**
   * A single fetch, with a timeout enforced by AbortController.
   * @param {string} url
   * @param {AbortSignal} [externalSignal]
   * @returns {Promise<unknown>}
   */
  async #fetchOnce(url, externalSignal) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), this.timeoutMs);

    const forwardAbort = () => controller.abort('caller-aborted');
    externalSignal?.addEventListener('abort', forwardAbort, { once: true });

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new ApiError(`Request failed with status ${response.status}`, {
          kind: 'http',
          status: response.status,
          url,
        });
      }

      try {
        return await response.json();
      } catch (error) {
        throw new ApiError('The server sent a response we could not read.', {
          kind: 'parse',
          url,
          cause: error,
        });
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;

      if (error?.name === 'AbortError') {
        // Distinguish "we gave up waiting" from "the caller cancelled".
        const reason = controller.signal.reason;
        throw new ApiError(
          reason === 'timeout' ? 'The request took too long.' : 'The request was cancelled.',
          { kind: reason === 'timeout' ? 'timeout' : 'unknown', url, cause: error }
        );
      }

      // A TypeError from fetch means the request never left the device:
      // no connection, DNS failure, or a blocked CORS preflight.
      throw new ApiError('We could not reach the network.', {
        kind: 'offline',
        url,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', forwardAbort);
    }
  }

  /**
   * @param {string} cacheKey
   * @param {{ requireFresh: boolean }} options
   * @returns {{ payload: unknown, fetchedAt: number, expiresAt: number }|null}
   */
  #readCache(cacheKey, { requireFresh }) {
    const envelope = store.get(cacheKey, null);
    if (!envelope || typeof envelope !== 'object' || !('payload' in envelope)) return null;
    if (requireFresh && Date.now() > envelope.expiresAt) return null;
    return envelope;
  }

  /**
   * Wrap a payload in a dated envelope so it can expire and be re-hydrated.
   * @param {string} cacheKey
   * @param {unknown} payload
   * @param {number} ttl
   */
  #writeCache(cacheKey, payload, ttl) {
    const fetchedAt = Date.now();
    store.set(cacheKey, { payload, fetchedAt, expiresAt: fetchedAt + ttl });
  }
}

/** The single client shared by every service. */
export const api = new ApiClient();
