/**
 * @file Attendee — one RSVP, its status transitions, and its check-in state.
 */

import { RSVP_STATUSES } from '../config/constants.js';
import { uid } from '../utils/id.js';

export class Attendee {
  /** @param {object} [data] */
  constructor(data = {}) {
    this.id = data.id ?? uid('att');
    this.name = (data.name ?? '').trim();
    this.status = RSVP_STATUSES.includes(data.status) ? data.status : 'going';
    /** Additional people this person is bringing — the "+1" the group chat never counted. */
    this.guests = Math.max(0, Number(data.guests) || 0);
    this.checkedInAt = data.checkedInAt ?? null;
    this.note = data.note ?? '';
    this.createdAt = data.createdAt ?? new Date().toISOString();
  }

  /* ---- Derived state ---------------------------------------------------- */

  /** @returns {number} this person plus anyone they are bringing */
  get headcount() {
    return 1 + this.guests;
  }

  /** @returns {boolean} counts against capacity */
  get isConfirmed() {
    return this.status === 'going';
  }

  /** @returns {boolean} */
  get isWaitlisted() {
    return this.status === 'waitlist';
  }

  /** @returns {boolean} */
  get hasArrived() {
    return Boolean(this.checkedInAt);
  }

  /* ---- Transitions ------------------------------------------------------ */
  /* Each returns a new instance rather than mutating, so a repository write is
     always an explicit save and a stale reference can never leak a change. */

  /**
   * @param {'going'|'maybe'|'declined'|'waitlist'} status
   * @returns {Attendee}
   */
  withStatus(status) {
    if (!RSVP_STATUSES.includes(status)) {
      throw new RangeError(`Unknown RSVP status: ${status}`);
    }
    return new Attendee({ ...this.toJSON(), status });
  }

  /**
   * Promote off the waitlist. A no-op unless the person is actually waitlisted,
   * so bulk promotion can be applied blindly across a roster.
   * @returns {Attendee}
   */
  promoted() {
    return this.isWaitlisted ? this.withStatus('going') : this;
  }

  /**
   * @param {number} guests
   * @returns {Attendee}
   */
  withGuests(guests) {
    return new Attendee({ ...this.toJSON(), guests: Math.max(0, Number(guests) || 0) });
  }

  /**
   * Mark arrival. Re-tapping a name does NOT overwrite the original timestamp —
   * at a door, a double tap is far more likely than a genuine re-arrival.
   * @param {string} [isoNow]
   * @returns {Attendee}
   */
  checkedIn(isoNow = new Date().toISOString()) {
    if (this.hasArrived) return this;
    return new Attendee({ ...this.toJSON(), checkedInAt: isoNow });
  }

  /** @returns {Attendee} */
  checkedOut() {
    return new Attendee({ ...this.toJSON(), checkedInAt: null });
  }

  /* ---- Serialization ---------------------------------------------------- */

  /** @returns {object} */
  toJSON() {
    return {
      id: this.id,
      name: this.name,
      status: this.status,
      guests: this.guests,
      checkedInAt: this.checkedInAt,
      note: this.note,
      createdAt: this.createdAt,
    };
  }

  /** @param {object} raw @returns {Attendee} */
  static fromJSON(raw) {
    return new Attendee(raw);
  }

  /* ---- Collection helpers ----------------------------------------------- */

  /**
   * Total confirmed headcount, guests included. This is the number the
   * coordinator actually buys food against.
   * @param {Attendee[]} attendees
   * @returns {number}
   */
  static confirmedHeadcount(attendees) {
    return attendees
      .filter((attendee) => attendee.isConfirmed)
      .reduce((total, attendee) => total + attendee.headcount, 0);
  }

  /**
   * @param {Attendee[]} attendees
   * @returns {{ going: number, maybe: number, declined: number, waitlist: number, headcount: number, arrived: number }}
   */
  static tally(attendees) {
    const counts = { going: 0, maybe: 0, declined: 0, waitlist: 0 };
    let arrived = 0;

    attendees.forEach((attendee) => {
      counts[attendee.status] += 1;
      if (attendee.hasArrived) arrived += 1;
    });

    return { ...counts, headcount: Attendee.confirmedHeadcount(attendees), arrived };
  }

  /**
   * Waitlist order is arrival order — first to respond is first promoted.
   * @param {Attendee[]} attendees
   * @returns {Attendee[]}
   */
  static waitlistQueue(attendees) {
    return attendees
      .filter((attendee) => attendee.isWaitlisted)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}
