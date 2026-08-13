/**
 * @file EventRepository — CRUD over the event collection, plus the filtering,
 * searching and sorting the dashboard and calendar run against it.
 *
 * Filtering happens here rather than in the view so that the dashboard, the
 * calendar and the report all agree on what "upcoming" means.
 */

import { Repository } from '../core/Repository.js';
import { STORAGE_KEYS } from '../config/constants.js';
import { TOPICS } from '../core/EventBus.js';
import { EventModel } from '../models/EventModel.js';
import { toLocalDateKey, daysBetween } from '../utils/dateUtils.js';
import { attendeeRepositoryFor } from './AttendeeRepository.js';
import { assignmentRepositoryFor } from './AssignmentRepository.js';
import { budgetRepositoryFor } from './BudgetRepository.js';
import { Attendee } from '../models/Attendee.js';

class EventRepository extends Repository {
  constructor() {
    super({
      key: STORAGE_KEYS.events,
      topic: TOPICS.eventsChanged,
      hydrate: EventModel.fromJSON,
    });
  }

  /**
   * Remove an event and everything that belongs to it. Without this, deleting
   * an event would leave orphaned attendee, assignment and budget keys behind,
   * silently consuming the 5MB budget forever.
   * @param {string} id
   * @returns {boolean}
   */
  removeWithChildren(id) {
    attendeeRepositoryFor(id).clear();
    assignmentRepositoryFor(id).clear();
    budgetRepositoryFor(id).clear();
    return this.remove(id);
  }

  /** @returns {EventModel[]} soonest first */
  upcoming() {
    return this.where((event) => event.effectiveStatus === 'upcoming').sort((a, b) =>
      a.startISO.localeCompare(b.startISO)
    );
  }

  /** @returns {EventModel[]} most recent first */
  past() {
    return this.where((event) => event.effectiveStatus === 'past').sort((a, b) =>
      b.startISO.localeCompare(a.startISO)
    );
  }

  /**
   * Every event that starts on a given local date.
   * @param {string} dateKey "YYYY-MM-DD"
   * @returns {EventModel[]}
   */
  onDate(dateKey) {
    return this.where((event) => toLocalDateKey(new Date(event.startISO)) === dateKey);
  }

  /**
   * Events grouped by local date key — what the calendar grid needs to paint
   * its dots in a single pass rather than one filter per cell.
   * @returns {Map<string, EventModel[]>}
   */
  groupedByDate() {
    const map = new Map();
    this.all().forEach((event) => {
      if (!event.startISO) return;
      const key = toLocalDateKey(new Date(event.startISO));
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(event);
    });
    return map;
  }

  /**
   * Confirmed headcount for an event, read through the attendee repository.
   * @param {string} eventId
   * @returns {number}
   */
  headcountFor(eventId) {
    return Attendee.confirmedHeadcount(attendeeRepositoryFor(eventId).all());
  }

  /**
   * Apply the dashboard's filter, search and sort in one place.
   *
   * @param {object} query
   * @param {'all'|'upcoming'|'past'|'cancelled'} [query.status]
   * @param {string} [query.type] event type id, or 'all'
   * @param {string} [query.month] "YYYY-MM", or 'all'
   * @param {string} [query.search] matches title or venue
   * @param {'date-asc'|'date-desc'|'fill-desc'} [query.sort]
   * @returns {EventModel[]}
   */
  query({ status = 'all', type = 'all', month = 'all', search = '', sort = 'date-asc' } = {}) {
    const term = search.trim().toLowerCase();

    let results = this.all();

    if (status !== 'all') {
      results = results.filter((event) => event.effectiveStatus === status);
    }

    if (type !== 'all') {
      results = results.filter((event) => event.type === type);
    }

    if (month !== 'all') {
      results = results.filter((event) => (event.startISO ?? '').slice(0, 7) === month);
    }

    if (term) {
      results = results.filter(
        (event) =>
          event.title.toLowerCase().includes(term) ||
          event.location.name.toLowerCase().includes(term) ||
          event.location.address.toLowerCase().includes(term)
      );
    }

    return this.#sort(results, sort);
  }

  /**
   * @param {EventModel[]} events
   * @param {string} sort
   * @returns {EventModel[]}
   */
  #sort(events, sort) {
    const sorted = [...events];

    if (sort === 'date-desc') {
      return sorted.sort((a, b) => b.startISO.localeCompare(a.startISO));
    }

    if (sort === 'fill-desc') {
      // Unlimited-capacity events have no meaningful fill rate, so they sort
      // last rather than pretending to be 0% full.
      return sorted.sort((a, b) => {
        const fillA = a.hasCapacityLimit ? a.fillRatio(this.headcountFor(a.id)) : -1;
        const fillB = b.hasCapacityLimit ? b.fillRatio(this.headcountFor(b.id)) : -1;
        return fillB - fillA;
      });
    }

    return sorted.sort((a, b) => a.startISO.localeCompare(b.startISO));
  }

  /**
   * Detect scheduling collisions against events already saved locally.
   *
   * This is one half of the smart date check: an API array of holidays joined
   * against a localStorage array of events. The other half lives in
   * HolidayService.
   *
   * @param {string} startISO
   * @param {string} [excludeId] the event being edited
   * @param {number} [windowHours]
   * @returns {EventModel[]}
   */
  findCollisions(startISO, excludeId = null, windowHours = 2) {
    if (!startISO) return [];
    const target = new Date(startISO).getTime();
    if (Number.isNaN(target)) return [];
    const windowMs = windowHours * 3_600_000;

    return this.all().filter((event) => {
      if (event.id === excludeId || event.isCancelled || !event.startISO) return false;
      const other = new Date(event.startISO).getTime();
      return Math.abs(other - target) <= windowMs;
    });
  }

  /**
   * The months that actually contain events, for the month filter dropdown.
   * @returns {string[]} "YYYY-MM", newest first
   */
  availableMonths() {
    const months = new Set(
      this.all()
        .map((event) => (event.startISO ?? '').slice(0, 7))
        .filter(Boolean)
    );
    return [...months].sort((a, b) => b.localeCompare(a));
  }

  /**
   * Aggregate numbers for the dashboard header.
   * @returns {{ total: number, upcoming: number, nextInDays: number|null }}
   */
  stats() {
    const upcoming = this.upcoming();
    return {
      total: this.count(),
      upcoming: upcoming.length,
      nextInDays: upcoming[0] ? daysBetween(new Date(), new Date(upcoming[0].startISO)) : null,
    };
  }
}

/** The single event repository shared by every view. */
export const eventRepository = new EventRepository();
