/**
 * @file EventModel — an event, its validation, and its derived state.
 *
 * Business rules live here rather than inside a template. "Is this event
 * full?", "is it past?", "should it show a forecast?" are asked in several
 * places (card, detail page, calendar, report) and must answer identically
 * every time, so each one is a getter on the model.
 */

import {
  EVENT_TYPE_IDS,
  EVENT_STATUSES,
  FORECAST_HORIZON_DAYS,
  NEARLY_FULL_AT,
} from '../config/constants.js';
import { isValidISO, isWithinForecastWindow } from '../utils/dateUtils.js';
import { validate, rules } from '../utils/validate.js';
import { uid } from '../utils/id.js';

/**
 * Coerce a stored value to a coordinate, preserving "we don't know".
 *
 * The obvious `Number.isFinite(Number(value))` is wrong here: `Number(null)`
 * is `0`, which is finite, so a venue typed by hand — which stores
 * `lat: null` — would silently become latitude 0. That reads as a real
 * coordinate everywhere downstream, and the event ends up mapped to Null
 * Island with a forecast for the Gulf of Guinea.
 *
 * @param {unknown} value
 * @returns {number|null}
 */
function toCoordinate(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export class EventModel {
  /**
   * @param {object} [data]
   */
  constructor(data = {}) {
    this.id = data.id ?? uid('evt');
    this.title = data.title ?? '';
    this.description = data.description ?? '';
    this.type = EVENT_TYPE_IDS.includes(data.type) ? data.type : 'social';
    this.status = EVENT_STATUSES.includes(data.status) ? data.status : 'upcoming';
    this.startISO = data.startISO ?? '';
    this.endISO = data.endISO ?? '';
    this.isOutdoor = Boolean(data.isOutdoor);
    this.capacity = Number.isFinite(Number(data.capacity)) ? Number(data.capacity) : 0;
    this.coverUrl = data.coverUrl ?? '';

    /** @type {{ name: string, address: string, lat: number|null, lng: number|null, placeId: string }} */
    this.location = {
      name: data.location?.name ?? '',
      address: data.location?.address ?? '',
      lat: toCoordinate(data.location?.lat),
      lng: toCoordinate(data.location?.lng),
      placeId: data.location?.placeId ?? '',
    };

    /** @type {{ label: string, qtyNeeded: number, category: string }[]} */
    this.needs = Array.isArray(data.needs) ? data.needs : [];

    this.createdAt = data.createdAt ?? new Date().toISOString();
    this.updatedAt = data.updatedAt ?? this.createdAt;
  }

  /* ---- Derived state ---------------------------------------------------- */

  /** @returns {boolean} the start time is in the past */
  get isPast() {
    if (!isValidISO(this.startISO)) return false;
    const reference = isValidISO(this.endISO) ? this.endISO : this.startISO;
    return new Date(reference).getTime() < Date.now();
  }

  /** @returns {boolean} */
  get isCancelled() {
    return this.status === 'cancelled';
  }

  /**
   * The status to display, which is not always the status that is stored: an
   * upcoming event silently becomes "past" once its end time passes, without
   * anyone having to run a migration or open the app at the right moment.
   * @returns {'upcoming'|'past'|'cancelled'}
   */
  get effectiveStatus() {
    if (this.isCancelled) return 'cancelled';
    return this.isPast ? 'past' : 'upcoming';
  }

  /** @returns {boolean} coordinates are good enough to geocode a map or forecast */
  get hasCoordinates() {
    return Number.isFinite(this.location.lat) && Number.isFinite(this.location.lng);
  }

  /**
   * A forecast is only shown when it is both meaningful and available: the
   * event is outdoors, we know where it is, and it starts inside the API's
   * five-day horizon. Otherwise the strip is suppressed entirely rather than
   * rendered empty.
   * @returns {boolean}
   */
  get wantsForecast() {
    return (
      this.isOutdoor &&
      this.hasCoordinates &&
      !this.isCancelled &&
      isWithinForecastWindow(this.startISO, FORECAST_HORIZON_DAYS)
    );
  }

  /** @returns {boolean} capacity is unlimited when it is zero */
  get hasCapacityLimit() {
    return this.capacity > 0;
  }

  /**
   * Fill ratio against capacity, clamped to 1.
   * @param {number} goingCount
   * @returns {number} 0–1, or 0 when capacity is unlimited
   */
  fillRatio(goingCount) {
    if (!this.hasCapacityLimit) return 0;
    return Math.min(goingCount / this.capacity, 1);
  }

  /**
   * @param {number} goingCount
   * @returns {'ok'|'warn'|'full'}
   */
  fillLevel(goingCount) {
    if (!this.hasCapacityLimit) return 'ok';
    const ratio = goingCount / this.capacity;
    if (ratio >= 1) return 'full';
    return ratio >= NEARLY_FULL_AT ? 'warn' : 'ok';
  }

  /**
   * @param {number} goingCount
   * @returns {number} remaining places, or Infinity when unlimited
   */
  seatsLeft(goingCount) {
    if (!this.hasCapacityLimit) return Infinity;
    return Math.max(this.capacity - goingCount, 0);
  }

  /* ---- Validation -------------------------------------------------------- */

  /**
   * The rules for one wizard step, so the builder can validate step by step
   * and the whole form on submit using the same definitions.
   * @param {1|2|3} [step] omit to validate everything
   * @returns {import('../utils/validate.js').ValidationResult}
   */
  validateStep(step) {
    const schemas = {
      1: {
        title: [rules.required, rules.minLength(3), rules.maxLength(80)],
        type: [rules.oneOf(EVENT_TYPE_IDS)],
        description: [rules.maxLength(600)],
      },
      2: {
        startISO: [rules.required, rules.isoDate],
        endISO: [rules.afterField('startISO')],
        'location.name': [rules.required],
      },
      3: {
        capacity: [rules.numberBetween(0, 100000)],
      },
    };

    const schema = step ? schemas[step] : { ...schemas[1], ...schemas[2], ...schemas[3] };

    // Flatten so a dotted rule key like "location.name" can be looked up.
    const values = {
      ...this,
      'location.name': this.location.name,
    };

    return validate(values, schema);
  }

  /** @returns {boolean} */
  get isValid() {
    return this.validateStep().valid;
  }

  /* ---- Serialization ----------------------------------------------------- */

  /**
   * Plain JSON for localStorage. Getters are deliberately excluded: derived
   * state is recomputed on hydrate so a stored record can never disagree with
   * the current rules.
   * @returns {object}
   */
  toJSON() {
    return {
      id: this.id,
      title: this.title,
      description: this.description,
      type: this.type,
      status: this.status,
      startISO: this.startISO,
      endISO: this.endISO,
      isOutdoor: this.isOutdoor,
      capacity: this.capacity,
      coverUrl: this.coverUrl,
      location: { ...this.location },
      needs: this.needs.map((need) => ({ ...need })),
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }

  /**
   * A compact representation for the share link. Keys are shortened and empty
   * values dropped, because this ends up Base64-encoded in a URL that someone
   * pastes into WhatsApp — every byte is visible to the user.
   * @returns {object}
   */
  toShareJSON() {
    const compact = {
      i: this.id,
      t: this.title,
      y: this.type,
      s: this.startISO,
      o: this.isOutdoor ? 1 : 0,
    };
    if (this.description) compact.d = this.description;
    if (this.endISO) compact.e = this.endISO;
    if (this.capacity) compact.c = this.capacity;
    if (this.coverUrl) compact.u = this.coverUrl;
    if (this.location.name) {
      compact.l = [
        this.location.name,
        this.location.address,
        this.location.lat ?? '',
        this.location.lng ?? '',
      ];
    }
    if (this.needs.length) {
      compact.n = this.needs.map((need) => [need.label, need.qtyNeeded]);
    }
    return compact;
  }

  /**
   * Rebuild a model from the compact share representation.
   * @param {object} compact
   * @returns {EventModel}
   */
  static fromShareJSON(compact) {
    const [name = '', address = '', lat = null, lng = null] = compact.l ?? [];
    return new EventModel({
      id: compact.i,
      title: compact.t,
      description: compact.d ?? '',
      type: compact.y,
      startISO: compact.s,
      endISO: compact.e ?? '',
      isOutdoor: compact.o === 1,
      capacity: compact.c ?? 0,
      coverUrl: compact.u ?? '',
      location: { name, address, lat, lng },
      needs: (compact.n ?? []).map(([label, qtyNeeded]) => ({
        label,
        qtyNeeded,
        category: 'item',
      })),
    });
  }

  /**
   * @param {object} raw
   * @returns {EventModel}
   */
  static fromJSON(raw) {
    return new EventModel(raw);
  }

  /**
   * Return a copy with changes applied and updatedAt refreshed.
   * @param {object} changes
   * @returns {EventModel}
   */
  with(changes) {
    return new EventModel({
      ...this.toJSON(),
      ...changes,
      location: { ...this.location, ...(changes.location ?? {}) },
      updatedAt: new Date().toISOString(),
    });
  }
}
