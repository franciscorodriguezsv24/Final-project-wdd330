/**
 * @file AttendeeRepository — the roster for one event.
 *
 * Attendees are stored per event under `gather:attendees:<eventId>`, so a
 * repository instance is scoped to an event rather than being a singleton.
 * Instances are memoized so that two components looking at the same event
 * share one object and therefore one view of the data.
 */

import { Repository } from '../core/Repository.js';
import { STORAGE_KEYS } from '../config/constants.js';
import { TOPICS } from '../core/EventBus.js';
import { Attendee } from '../models/Attendee.js';
import { findNearDuplicate } from '../utils/validate.js';

class AttendeeRepository extends Repository {
  /** @param {string} eventId */
  constructor(eventId) {
    super({
      key: STORAGE_KEYS.attendees(eventId),
      topic: TOPICS.attendeesChanged,
      hydrate: Attendee.fromJSON,
    });
    this.eventId = eventId;
  }

  /** @returns {ReturnType<typeof Attendee.tally>} */
  tally() {
    return Attendee.tally(this.all());
  }

  /** @returns {Attendee[]} */
  going() {
    return this.all().filter((attendee) => attendee.isConfirmed);
  }

  /** @returns {Attendee[]} in queue order */
  waitlist() {
    return Attendee.waitlistQueue(this.all());
  }

  /**
   * The roster the check-in screen shows: everyone who said they were coming,
   * with those who have not yet arrived listed first so the list shortens from
   * the top as people walk in.
   * @returns {Attendee[]}
   */
  checkInRoster() {
    return this.going().sort((a, b) => {
      if (a.hasArrived !== b.hasArrived) return a.hasArrived ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Is a name already on the roster? The caller confirms rather than this
   * method refusing, because two different people really can share a name.
   * @param {string} name
   * @returns {string|null}
   */
  findDuplicateName(name) {
    return findNearDuplicate(
      name,
      this.all().map((attendee) => attendee.name)
    );
  }

  /**
   * Add an RSVP, rolling into the waitlist when the event is already full.
   *
   * Capacity is measured in headcount, not in responses, so someone bringing
   * three guests to the last two places is waitlisted rather than silently
   * overfilling the event.
   *
   * @param {{ name: string, status?: string, guests?: number, note?: string }} data
   * @param {import('../models/EventModel.js').EventModel} event
   * @returns {Attendee} the attendee as actually stored
   */
  rsvp(data, event) {
    const requested = new Attendee(data);

    if (requested.isConfirmed && event.hasCapacityLimit) {
      const current = Attendee.confirmedHeadcount(this.all());
      if (current + requested.headcount > event.capacity) {
        return this.add(requested.withStatus('waitlist'));
      }
    }

    return this.add(requested);
  }

  /**
   * Promote from the waitlist until the next person would not fit.
   *
   * Called after any withdrawal. Promotion stops at the first person who is
   * too large a party rather than skipping them, which keeps the queue fair —
   * nobody is jumped just for bringing friends.
   *
   * @param {import('../models/EventModel.js').EventModel} event
   * @returns {Attendee[]} everyone promoted, in order
   */
  promoteFromWaitlist(event) {
    if (!event.hasCapacityLimit) return [];

    const all = this.all();
    const queue = Attendee.waitlistQueue(all);
    if (queue.length === 0) return [];

    let headcount = Attendee.confirmedHeadcount(all);
    const promoted = [];

    for (const candidate of queue) {
      if (headcount + candidate.headcount > event.capacity) break;
      promoted.push(candidate.promoted());
      headcount += candidate.headcount;
    }

    if (promoted.length === 0) return [];

    const promotedIds = new Set(promoted.map((attendee) => attendee.id));
    const next = all.map((attendee) =>
      promotedIds.has(attendee.id)
        ? promoted.find((candidate) => candidate.id === attendee.id)
        : attendee
    );

    // One write, one change event, even when several people move at once.
    this.replaceAll(next);
    return promoted;
  }

  /**
   * Mark someone as arrived.
   * @param {string} attendeeId
   * @returns {Attendee|null}
   */
  checkIn(attendeeId) {
    const attendee = this.find(attendeeId);
    if (!attendee) return null;
    return this.update(attendee.checkedIn());
  }

  /**
   * Undo an arrival — a mis-tap at a door needs to be reversible.
   * @param {string} attendeeId
   * @returns {Attendee|null}
   */
  undoCheckIn(attendeeId) {
    const attendee = this.find(attendeeId);
    if (!attendee) return null;
    return this.update(attendee.checkedOut());
  }

  /**
   * Someone who never RSVP'd but turned up anyway. They are recorded as
   * confirmed AND already arrived in one step.
   * @param {string} name
   * @returns {Attendee}
   */
  addWalkUp(name) {
    return this.add(new Attendee({ name, status: 'going', note: 'walk-up' }).checkedIn());
  }
}

/** @type {Map<string, AttendeeRepository>} */
const instances = new Map();

/**
 * Get the repository for one event, memoized.
 * @param {string} eventId
 * @returns {AttendeeRepository}
 */
export function attendeeRepositoryFor(eventId) {
  if (!instances.has(eventId)) instances.set(eventId, new AttendeeRepository(eventId));
  return instances.get(eventId);
}
