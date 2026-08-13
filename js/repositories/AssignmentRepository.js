/**
 * @file AssignmentRepository — the "who brings what" board for one event.
 */

import { Repository } from '../core/Repository.js';
import { STORAGE_KEYS } from '../config/constants.js';
import { TOPICS } from '../core/EventBus.js';
import { Assignment } from '../models/Assignment.js';

class AssignmentRepository extends Repository {
  /** @param {string} eventId */
  constructor(eventId) {
    super({
      key: STORAGE_KEYS.assignments(eventId),
      topic: TOPICS.assignmentsChanged,
      hydrate: Assignment.fromJSON,
    });
    this.eventId = eventId;
  }

  /** @returns {{ unclaimed: Assignment[], claimed: Assignment[] }} */
  partitioned() {
    return Assignment.partition(this.all());
  }

  /** @returns {ReturnType<typeof Assignment.coverageSummary>} */
  coverage() {
    return Assignment.coverageSummary(this.all());
  }

  /**
   * Seed the board from the needs list captured in the event builder. Existing
   * assignments are left alone so re-running this after an edit cannot wipe
   * claims people have already made.
   *
   * @param {{ label: string, qtyNeeded: number, category?: string }[]} needs
   * @returns {Assignment[]} only the ones actually created
   */
  seedFromNeeds(needs = []) {
    const existing = new Set(this.all().map((a) => a.label.toLowerCase()));
    const created = [];

    needs.forEach((need) => {
      const label = String(need.label ?? '').trim();
      if (!label || existing.has(label.toLowerCase())) return;
      created.push(this.add(new Assignment(need)));
      existing.add(label.toLowerCase());
    });

    return created;
  }

  /**
   * @param {string} assignmentId
   * @param {string} name
   * @param {number} qty
   * @returns {Assignment|null}
   */
  claim(assignmentId, name, qty = 1) {
    const assignment = this.find(assignmentId);
    if (!assignment) return null;
    return this.update(assignment.claim(name, qty));
  }

  /**
   * @param {string} assignmentId
   * @param {number} claimIndex
   * @returns {Assignment|null}
   */
  release(assignmentId, claimIndex) {
    const assignment = this.find(assignmentId);
    if (!assignment) return null;
    return this.update(assignment.release(claimIndex));
  }
}

/** @type {Map<string, AssignmentRepository>} */
const instances = new Map();

/**
 * @param {string} eventId
 * @returns {AssignmentRepository}
 */
export function assignmentRepositoryFor(eventId) {
  if (!instances.has(eventId)) instances.set(eventId, new AssignmentRepository(eventId));
  return instances.get(eventId);
}
